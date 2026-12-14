// src/data/csp-origins.ts
/**
 * Every third-party origin the app talks to at runtime (see src/data/sources.ts, docs/ENDPOINTS.md).
 * `vite.config.ts` puts these into the production Content-Security-Policy.
 * Add new data providers here, or the browser will block them in production;
 * `tests/unit/csp-origins.test.ts` fails if a URL in `src/` uses an origin missing from this list.
 */
export const DATA_ORIGINS: readonly string[] = [
  'https://tiles.openfreemap.org',
  'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com',
  'https://s3.amazonaws.com',
  'https://sentinel-cogs.s3.us-west-2.amazonaws.com',
  'https://earth-search.aws.element84.com',
  'https://planetarycomputer.microsoft.com',
  'https://ai4edataeuwest.blob.core.windows.net',
  'https://landsateuwest.blob.core.windows.net',
  'https://server.arcgisonline.com',
  'https://services.arcgisonline.com',
  'https://tiles.maps.eox.at',
  'https://photon.komoot.io',
  'https://nominatim.openstreetmap.org',
  'https://archive-api.open-meteo.com',
  'https://geo5.service24.rlp.de',
  'https://geo4.service24.rlp.de',
  'https://wfs.geoportail.lu',
];

/**
 * Cloudflare Turnstile (bot check for the cadastre proxy). Not a data provider, so it is not in
 * DATA_ORIGINS: `vite.config.ts` adds it to script-src, frame-src and connect-src only when the
 * site is built with `VITE_TURNSTILE_SITE_KEY`. See src/data/proxy-session.ts.
 */
export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
