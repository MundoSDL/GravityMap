// src/data/regional/types.ts
// The shape of a regional data source (v0.24.0): one adapter per place that publishes official
// traffic counts or zoning, picked by where the site is. Nothing here names a city: a city is a
// registry entry (see `registry.ts`), so adding one never touches the layers or the map.
import type { OfficialZone } from '../../analysis/zoning';
import type { TrafficCount } from '../../analysis/traffic';

/** West, south, east, north in degrees. */
export type BBox = [number, number, number, number];

export interface KindResult {
  zoning: OfficialZone[];
  traffic: TrafficCount[];
}
export type RegionalKind = keyof KindResult;

export interface RegionalSource<K extends RegionalKind = RegionalKind> {
  /** Stable id; also the `sourceId` on what it returns. */
  id: string;
  kind: K;
  /** Name shown to the user, e.g. "Stadt Trier land-use plan". */
  name: string;
  /** Where it applies. A site is served when its box meets one of these. */
  coverage: BBox[];
  /** Key into `DATA_SOURCES` for the licence and attribution, which the legend and exports show. */
  dataSourceId: string;
  /** Reads what lies inside the box. Throws when the service fails. */
  fetch(bbox: BBox, signal?: AbortSignal): Promise<KindResult[K]>;
}

/** What a loader reports back about a kind of regional data for a site. */
export interface RegionalOutcome<K extends RegionalKind> {
  /** What the sources returned, merged. */
  items: KindResult[K];
  /** Sources that were asked and answered (even with nothing in the box). */
  used: Array<{ id: string; name: string; dataSourceId: string }>;
  /** Sources that were asked and failed. */
  failed: Array<{ id: string; name: string }>;
}
