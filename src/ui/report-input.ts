// src/ui/report-input.ts
// Gathers what the site report needs from the app's state: the results that studies published
// (the walkshed) and the section lines drawn in the Section tab. Loaded when the report is made.
import { publishedResultsFor } from '../report/results';
import { SECTIONS_RESULT, SKETCHES_RESULT, type SectionReportItem } from '../report/results';
import { SECTION_DEPTH_M, sectionLines, sectionRelief } from '../state/sections';
import { lineToLocal, sectionProfiles } from './section-tab';
import { siteModel } from '../data/site-loader';
import { sketchReportItems } from '../report/sketch-items';
import { sketches, sketchesVisible } from '../state/sketches';

/** The results for the loaded site, by key id, for SiteReportInput.results. */
export function collectReportResults(siteId: string): Map<string, unknown> {
  const results = new Map<string, unknown>(publishedResultsFor(siteId));

  const profiles = sectionProfiles.value;
  const items: SectionReportItem[] = [];
  for (const line of sectionLines.value) {
    const profile = profiles.get(line.id);
    const local = lineToLocal(line);
    if (!profile || !local) continue;
    items.push({ tag: line.tag, kind: line.kind, a: local[0], b: local[1], profile });
  }
  if (items.length > 0) {
    results.set(SECTIONS_RESULT.id, { items, relief: sectionRelief.value, depth: SECTION_DEPTH_M });
  }
  // Sketch notes that show on the map get their own sheet.
  const model = siteModel.peek();
  if (model && sketchesVisible.peek() && sketches.peek().length > 0) {
    results.set(SKETCHES_RESULT.id, { items: sketchReportItems(sketches.peek(), model.origin) });
  }
  return results;
}
