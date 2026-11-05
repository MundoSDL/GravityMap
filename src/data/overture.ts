// src/data/overture.ts

export const OVERTURE_LATEST_RELEASE = '2026-10-21.0';
export const OVERTURE_FALLBACK_RELEASE = '2026-09-23.1';

export type OvertureTheme = 'buildings' | 'transportation' | 'base' | 'places' | 'divisions';

export function getOverturePmtilesUrl(
  theme: OvertureTheme,
  release: string = OVERTURE_LATEST_RELEASE,
): string {
  return `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/${theme}.pmtiles`;
}
