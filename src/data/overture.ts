// src/data/overture.ts

/**
 * Last-resort release names, used only when the bucket listing below cannot be read.
 * Overture keeps just the newest two or three tile releases on S3 and deletes older
 * ones, so a name written here goes stale within weeks. Keep these current, but never
 * rely on them: `listOvertureReleases()` finds what is really there.
 */
export const OVERTURE_LATEST_RELEASE = '2026-12-16.0';
export const OVERTURE_FALLBACK_RELEASE = '2026-11-18.0';

export type OvertureTheme = 'buildings' | 'transportation' | 'base' | 'places' | 'divisions';

const OVERTURE_BUCKET_URL = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';

export function getOverturePmtilesUrl(
  theme: OvertureTheme,
  release: string = OVERTURE_LATEST_RELEASE,
): string {
  return `${OVERTURE_BUCKET_URL}/tiles/${release}/${theme}.pmtiles`;
}

/** Pulls release names such as `2026-12-16.0` out of an S3 ListObjectsV2 XML answer, newest first. */
export function parseOvertureReleases(xml: string): string[] {
  const found = new Set<string>();
  for (const m of xml.matchAll(/<Prefix>tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)) {
    if (m[1]) found.add(m[1]);
  }
  // Names are date-first, so a plain string sort is a date sort (ties break on the suffix).
  return [...found].sort().reverse();
}

let releasesPromise: Promise<string[]> | null = null;

/**
 * Releases to try, newest first. Asks the public bucket which tile releases exist right
 * now (the bucket allows cross-origin reads), and appends the built-in names as a safety
 * net. The answer is kept for the life of the page or worker; a failed lookup is not kept,
 * so the next load tries again.
 */
export function listOvertureReleases(): Promise<string[]> {
  releasesPromise ??= (async () => {
    const builtIn = [OVERTURE_LATEST_RELEASE, OVERTURE_FALLBACK_RELEASE];
    try {
      const res = await fetch(`${OVERTURE_BUCKET_URL}/?list-type=2&prefix=tiles/&delimiter=/`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const live = parseOvertureReleases(await res.text());
      if (live.length === 0) throw new Error('no releases listed');
      return [...live, ...builtIn.filter((r) => !live.includes(r))];
    } catch {
      releasesPromise = null;
      return builtIn;
    }
  })();
  return releasesPromise;
}
