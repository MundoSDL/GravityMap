// src/report/results.ts
// Where studies leave their results for the site report. A study calls publishReportResult()
// when it finishes; the report reads the results of the site that is loaded. Results of another
// site are never used. Not reactive on purpose: the report reads once, when it is made.
import type { SectionProfile } from '../analysis/section-profile';
import type { WalkshedResult } from '../analysis/walkshed';
import type { SketchesReportData } from './sketch-items';
import { resultKey, type ReportResults, type ResultKey } from './types';

interface Published {
  siteId: string;
  value: unknown;
}

const store = new Map<string, Published>();

export function publishReportResult<T>(key: ResultKey<T>, siteId: string, value: T | null): void {
  if (value === null) store.delete(key.id);
  else store.set(key.id, { siteId, value });
}

/** Every published result that belongs to this site, by key id. */
export function publishedResultsFor(siteId: string): ReportResults {
  const out = new Map<string, unknown>();
  for (const [id, p] of store) if (p.siteId === siteId) out.set(id, p.value);
  return out;
}

export function clearPublishedResults(): void {
  store.clear();
}

/** One row of the places table: a category and its count within each walk band. */
export interface WalkPlaceRow {
  id: string;
  /** Name as the layer list shows it. */
  name: string;
  color: string;
  /** Places within 5, 10 and 15 minutes (each includes the shorter walks). */
  counts: number[];
}

/** The walkshed of the site and the places along it (published by the Walkshed panel). */
export interface WalkReportData {
  walkshed: WalkshedResult;
  /** Places by category, in layer-list order; null while or if they were not counted. */
  places: WalkPlaceRow[] | null;
  /** True when only the loaded streets were used because the wider fetch failed. */
  loadedOnly: boolean;
}

export const WALK_RESULT = resultKey<WalkReportData>('walkshed');

/** One drawn section line with its profile (published by the report collector). */
export interface SectionReportItem {
  /** A, B, C or D; the line runs from A to A′. */
  tag: string;
  kind: 'long' | 'cross';
  /** Ends of the line in local metres. */
  a: [number, number];
  b: [number, number];
  profile: SectionProfile;
}

export interface SectionsReportData {
  items: SectionReportItem[];
  /** Vertical exaggeration of the ground, as in the Section tab. */
  relief: number;
  /** How far behind the cut buildings are drawn, metres. */
  depth: number;
}

export const SECTIONS_RESULT = resultKey<SectionsReportData>('sections');

/** Sketch notes drawn on the map (published by the report collector). */
export const SKETCHES_RESULT = resultKey<SketchesReportData>('sketches');

/** Pictures of sketch labels that the report font cannot draw (Arabic and other scripts), by label. */
export interface SketchLabelImages {
  byLabel: Record<string, { dataUrl: string; aspect: number }>;
}
export const SKETCH_LABEL_IMAGES = resultKey<SketchLabelImages>('sketch-label-images');
