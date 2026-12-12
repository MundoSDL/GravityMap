// src/report/types.ts
// Shapes shared by the site report: its input, the context a page draws with, and the page
// definition that features register (see registry.ts). Type-only, so any module may import it.
import type { jsPDF } from 'jspdf';
import type { LocalSite } from '../analysis/metrics';
import type { SunHoursBandProps } from '../analysis/sun';
import type { TerrainAnalysisResult } from '../analysis/terrain';
import type { SiteModel, SunAnalysis, WindRose } from '../model/types';

export type PdfDoc = jsPDF;

export type SunAnalysisResult = SunAnalysis;

export interface SunHoursGrid {
  width: number;
  height: number;
  cellSize_m: number;
  values: Float32Array;
  bbox?: GeoJSON.BBox;
  maxPossibleHours?: number;
  bandPolygons?: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
}

export type WindRoseData = WindRose & {
  meanSpeed_ms?: number;
};

/** A typed name for a result that a study leaves for the report (see results.ts). */
export interface ResultKey<T> {
  readonly id: string;
  /** Never set; carries the result type for the compiler. */
  readonly __type?: T;
}

export function resultKey<T>(id: string): ResultKey<T> {
  return { id };
}

/** Results published by studies, by key id. */
export type ReportResults = ReadonlyMap<string, unknown>;

/** What to do with a page whose study has not been run. */
export type MissingPagePolicy = 'placeholder' | 'omit';

export interface SiteReportInput {
  model: SiteModel;
  projectTitle: string;
  terrain?: TerrainAnalysisResult | null;
  sunAnalysis?: SunAnalysisResult | null;
  sunHoursGrid?: SunHoursGrid | null;
  windRose?: WindRoseData | null;
  seasonalWindRoses?: Partial<Record<'DJF' | 'MAM' | 'JJA' | 'SON', WindRoseData>>;
  /** The date the app's sun studies use (YYYY-MM-DD); 21 Dec of the site's year when unset. */
  analysisDateISO?: string;
  /** Results that other studies left for the report (walkshed, and any later feature). */
  results?: ReportResults;
  /** A page whose study was not run is drawn as a "Not run" page (default) or left out. */
  missingPages?: MissingPagePolicy;
  /** True: fetch nothing the report lacks (the wind rose); pages without data read "Not run". */
  offline?: boolean;
}

export interface SiteReportComputedMetrics {
  siteArea_m2: number;
  siteArea_ha: number;
  buildingsInsideSiteCount: number;
  buildingsInContextCount: number;
  buildingFootprintArea_m2: number;
  footprintCoverage_pct: number;
  estimatedGfa_m2: number;
  estimatedFar: number;
  meanHeight_m: number;
  maxHeight_m: number;
  heightMix: {
    measuredPct: number;
    floorsPct: number;
    defaultPct: number;
  };
  useBreakdown: Array<{
    use: string;
    count: number;
    footprintArea_m2: number;
    pct: number;
  }>;
  landCoverSummary: {
    greenArea_m2: number;
    waterArea_m2: number;
    roadCount: number;
    parcelCount: number;
  };
  solsticeSunTable: Array<{
    label: string;
    dateISO: string;
    h09: { alt: number; az: number };
    h12: { alt: number; az: number };
    h15: { alt: number; az: number };
  }>;
}

/** A page of the finished report: its place, sheet code and whether its study had run. */
export interface PlannedPage {
  id: string;
  /** 1-based position in the report. */
  number: number;
  /** Sheet code, A-01 … A-nn, by position, so a page added later slots in without renumbering code. */
  sheet: string;
  title: string;
  /** False when the study was not run and the page is a "Not run" placeholder. */
  ready: boolean;
  sources: readonly string[];
}

export interface ReportContext {
  readonly input: SiteReportInput;
  readonly model: SiteModel;
  readonly metrics: SiteReportComputedMetrics;
  /** Year of the analysis date. */
  readonly year: number;
  /** The date date-specific studies use, YYYY-MM-DD. */
  readonly dateIso: string;
  /** The loaded site in local metres. */
  readonly local: LocalSite;
  /** The pages of this report, in order; filled in before any page is drawn. */
  plan: PlannedPage[];
  /** A result a study left for the report, or one a page's prepare() worked out. */
  result<T>(key: ResultKey<T>): T | undefined;
  setResult<T>(key: ResultKey<T>, value: T): void;
}

export type Availability = true | { reason: string; hint: string };

export interface PageInfo {
  number: number;
  total: number;
  sheet: string;
}

export interface RenderOutcome {
  /** Scale text for the footer, for example "1:2,500"; "n/a" when the page has no plan. */
  scale?: string;
}

/**
 * One page of the report. A feature adds a page by calling registerReportPage() with one of
 * these; the report numbers it, lists it on the cover and its sources on the last page.
 */
export interface ReportPage {
  /** Unique, stable id, for example "walkshed". */
  id: string;
  /** Sorts the pages. Built-in pages use 100, 200 … 1200; use a number between to slot in. */
  order: number;
  /** Page title in the header and the contents list. */
  title: string;
  /** DATA_SOURCES ids the page draws on; they are credited on the sources page. */
  sources?: readonly string[];
  /** Works out data the page needs and the app does not hold; may fetch. A throw = not run. */
  prepare?: (ctx: ReportContext) => void | Promise<void>;
  /**
   * True for a page that only exists when the user made something for it (sketch notes): with no
   * data it is left out instead of showing a "Not run" sheet.
   */
  optional?: boolean;
  /** Says whether the page has what it needs; if not, why and how to fix it. */
  availability?: (ctx: ReportContext) => Availability;
  /** Draws the page body between the header and the footer. */
  render: (ctx: ReportContext, doc: PdfDoc, page: PageInfo) => RenderOutcome | void;
}
