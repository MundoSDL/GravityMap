// src/privacy/recipients.ts
/**
 * Outside services that receive requests from the visitor's browser, for the privacy policy
 * (GDPR Art. 13(1)(e) and (f)). The policy pages in `public/legal/` are generated from this
 * list (`npm run legal`), and `tests/unit/privacy.test.ts` checks that every origin in
 * `DATA_ORIGINS` (the production CSP) and `TURNSTILE_ORIGIN` belong to a recipient listed here.
 */

export interface Recipient {
  /** Translation id for the purpose text (see `scripts/legal-content.ts`). */
  id: string;
  name: string;
  /** Hosts the browser contacts. */
  hosts: readonly string[];
  /** The provider's privacy policy, or its home page where no policy URL is known. */
  policyUrl: string;
  /** Where the provider is based: 'EU', 'CH' or 'US'. */
  region: 'EU' | 'CH' | 'US';
  /** True when the request can happen before the user acts (opening map view). */
  onOpen: boolean;
}

export const RECIPIENTS: readonly Recipient[] = [
  {
    id: 'hosting',
    name: 'Cloudflare (Cloudflare, Inc.), hosting',
    hosts: ['gravity-map.com'],
    policyUrl: 'https://www.cloudflare.com/privacypolicy/',
    region: 'US',
    onOpen: true,
  },
  {
    id: 'basemap',
    name: 'OpenFreeMap',
    hosts: ['tiles.openfreemap.org'],
    policyUrl: 'https://openfreemap.org',
    region: 'EU',
    onOpen: true,
  },
  {
    id: 'aws',
    name: 'Amazon Web Services (Overture Maps, Terrain Tiles, Sentinel-2)',
    hosts: [
      'overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com',
      's3.amazonaws.com',
      'sentinel-cogs.s3.us-west-2.amazonaws.com',
    ],
    policyUrl: 'https://aws.amazon.com/privacy/',
    region: 'US',
    onOpen: false,
  },
  {
    id: 'weather',
    name: 'Open-Meteo',
    hosts: ['archive-api.open-meteo.com'],
    policyUrl: 'https://open-meteo.com/en/terms',
    region: 'CH',
    onOpen: false,
  },
  {
    id: 'photon',
    name: 'Photon (komoot GmbH)',
    hosts: ['photon.komoot.io'],
    policyUrl: 'https://www.komoot.com/privacy',
    region: 'EU',
    onOpen: false,
  },
  {
    id: 'nominatim',
    name: 'Nominatim (OpenStreetMap Foundation)',
    hosts: ['nominatim.openstreetmap.org'],
    policyUrl: 'https://osmfoundation.org/wiki/Privacy_Policy',
    region: 'EU',
    onOpen: false,
  },
  {
    id: 'earthsearch',
    name: 'Earth Search (Element 84, Inc.)',
    hosts: ['earth-search.aws.element84.com'],
    policyUrl: 'https://element84.com',
    region: 'US',
    onOpen: false,
  },
  {
    id: 'planetary',
    name: 'Microsoft Planetary Computer',
    hosts: [
      'planetarycomputer.microsoft.com',
      'ai4edataeuwest.blob.core.windows.net',
      'landsateuwest.blob.core.windows.net',
    ],
    policyUrl: 'https://privacy.microsoft.com/privacystatement',
    region: 'US',
    onOpen: false,
  },
  {
    id: 'esri',
    name: 'Esri World Imagery',
    hosts: ['server.arcgisonline.com', 'services.arcgisonline.com'],
    policyUrl: 'https://www.esri.com/en-us/privacy/overview',
    region: 'US',
    onOpen: false,
  },
  {
    id: 'eox',
    name: 'EOX IT Services GmbH (Sentinel-2 cloudless)',
    hosts: ['tiles.maps.eox.at'],
    policyUrl: 'https://eox.at',
    region: 'EU',
    onOpen: false,
  },
  {
    id: 'rlp',
    name: 'Landesamt für Vermessung und Geobasisinformation Rheinland-Pfalz',
    hosts: ['geo4.service24.rlp.de', 'geo5.service24.rlp.de'],
    policyUrl: 'https://lvermgeo.rlp.de',
    region: 'EU',
    onOpen: false,
  },
  {
    id: 'lux',
    name: 'Geoportail Luxembourg',
    hosts: ['wfs.geoportail.lu'],
    policyUrl: 'https://www.geoportail.lu',
    region: 'EU',
    onOpen: false,
  },
  {
    id: 'proxy',
    name: 'Cloudflare (CORS proxy, only if the site is built with one)',
    hosts: ['workers.dev'],
    policyUrl: 'https://www.cloudflare.com/privacypolicy/',
    region: 'US',
    onOpen: false,
  },
  {
    id: 'turnstile',
    name: 'Cloudflare Turnstile (Cloudflare, Inc.), only if the site is built with a bot check',
    hosts: ['challenges.cloudflare.com'],
    policyUrl: 'https://www.cloudflare.com/turnstile-privacy-policy/',
    region: 'US',
    onOpen: false,
  },
];
