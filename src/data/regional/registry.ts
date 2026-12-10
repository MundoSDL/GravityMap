// src/data/regional/registry.ts
// The list of official feeds, and which of them serve a site. Official feeds are listed first-class
// here, one entry per place; the global estimates (road class for traffic, mapped land use for
// zoning) need no entry and fill in wherever nothing here covers the site.
//
// To add a city or a country:
//   1. check that the service sends CORS headers, and that its licence allows reuse (open data
//      licence or written permission); record both in `docs/ENDPOINTS.md` and `src/data/sources.ts`;
//   2. add its origin to `src/data/csp-origins.ts` and to the privacy policy;
//   3. add one `zoningFeed(...)` or `trafficFeed(...)` entry below, with the box it covers and a
//      `map` that turns its field names and codes into GravityMap's.
// Nothing else changes: the layers, legend, exports and tests read this list.
import type { BBox, KindResult, RegionalKind, RegionalOutcome, RegionalSource } from './types';

// No official feed has been verified yet: each needs a live endpoint check (CORS and licence)
// that could not be made from the build environment. Amman and Trier (see docs/ENDPOINTS.md
// §2.2f) use the global estimates until their feeds are added here.
const BUILT_IN: RegionalSource[] = [];

const extra: RegionalSource[] = [];

/** Every feed in use: the built-in list, then any added at run time (tests, future settings). */
export function regionalSources(): ReadonlyArray<RegionalSource> {
  return [...BUILT_IN, ...extra];
}

/** Adds a feed at run time; returns a function that takes it out again. */
export function registerRegionalSource(source: RegionalSource): () => void {
  extra.push(source);
  return () => {
    const i = extra.indexOf(source);
    if (i >= 0) extra.splice(i, 1);
  };
}

function meets(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** The feeds of one kind whose coverage meets the box, in list order. */
export function sourcesFor<K extends RegionalKind>(kind: K, bbox: BBox): RegionalSource<K>[] {
  return regionalSources().filter(
    (s): s is RegionalSource<K> => s.kind === kind && s.coverage.some((c) => meets(c, bbox)),
  );
}

/**
 * Asks every covering feed of one kind and merges what answers. A failing feed does not stop the
 * others, and is reported so the layer can say its official data did not load.
 */
export async function loadRegional<K extends RegionalKind>(
  kind: K,
  bbox: BBox,
  signal?: AbortSignal,
): Promise<RegionalOutcome<K>> {
  const sources = sourcesFor(kind, bbox);
  const settled = await Promise.allSettled(sources.map((s) => s.fetch(bbox, signal)));
  const items: unknown[] = [];
  const used: RegionalOutcome<K>['used'] = [];
  const failed: RegionalOutcome<K>['failed'] = [];
  settled.forEach((r, i) => {
    const s = sources[i]!;
    if (r.status === 'fulfilled') {
      items.push(...(r.value as unknown[]));
      used.push({ id: s.id, name: s.name, dataSourceId: s.dataSourceId });
    } else {
      failed.push({ id: s.id, name: s.name });
    }
  });
  return { items: items as KindResult[K], used, failed };
}
