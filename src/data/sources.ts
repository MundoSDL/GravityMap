// src/data/sources.ts

export interface DataSource {
  id: string;
  name: string;
  provider: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  url: string;
  commercialUse: boolean;
  notes?: string;
}

export const DATA_SOURCES: Record<string, DataSource> = {
  'openfreemap': {
    id: 'openfreemap',
    name: 'OpenFreeMap Basemap & Vector Tiles',
    provider: 'OpenFreeMap / OpenMapTiles / OpenStreetMap',
    license: 'ODbL 1.0 / CC BY 4.0 (style)',
    licenseUrl: 'https://openfreemap.org',
    attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
    url: 'https://tiles.openfreemap.org',
    commercialUse: true,
    notes: 'Free public tiles. Do not bulk download offline (>3,000 tiles or 50 MB).',
  },
  'overture-buildings': {
    id: 'overture-buildings',
    name: 'Overture Maps — Buildings',
    provider: 'Overture Maps Foundation / OpenStreetMap',
    license: 'ODbL 1.0',
    licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: '© OpenStreetMap contributors, Overture Maps Foundation',
    url: 'https://docs.overturemaps.org',
    commercialUse: true,
  },
  'overture-transportation': {
    id: 'overture-transportation',
    name: 'Overture Maps — Transportation',
    provider: 'Overture Maps Foundation / OpenStreetMap',
    license: 'ODbL 1.0',
    licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: '© OpenStreetMap contributors, Overture Maps Foundation',
    url: 'https://docs.overturemaps.org',
    commercialUse: true,
  },
  'overture-base': {
    id: 'overture-base',
    name: 'Overture Maps — Base (Land, Water, Land Use)',
    provider: 'Overture Maps Foundation / OpenStreetMap',
    license: 'ODbL 1.0',
    licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: '© OpenStreetMap contributors, Overture Maps Foundation',
    url: 'https://docs.overturemaps.org',
    commercialUse: true,
  },
  'overture-places': {
    id: 'overture-places',
    name: 'Overture Maps — Places',
    provider: 'Overture Maps Foundation',
    license: 'CDLA-Permissive-2.0',
    licenseUrl: 'https://cdla.dev/permissive-2-0/',
    attribution: '© Overture Maps Foundation (CDLA-Permissive-2.0)',
    url: 'https://docs.overturemaps.org',
    commercialUse: true,
  },
  'aws-terrarium': {
    id: 'aws-terrarium',
    name: 'AWS Terrain Tiles (Terrarium)',
    provider: 'Mapzen / Tilezen / AWS Open Data',
    license: 'Various Open Data (SRTM, EU-DEM, USGS 3DEP, etc.)',
    licenseUrl: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    attribution: 'Terrain Tiles: Mapzen / AWS Open Data, sources incl. SRTM, EU-DEM, USGS 3DEP',
    url: 'https://registry.opendata.aws/terrain-tiles/',
    commercialUse: true,
  },
  'open-meteo': {
    id: 'open-meteo',
    name: 'Open-Meteo Historical Weather API (ERA5)',
    provider: 'Open-Meteo.com / Copernicus ERA5',
    license: 'CC BY 4.0 (API free for non-commercial use)',
    licenseUrl: 'https://open-meteo.com/en/terms',
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)',
    url: 'https://open-meteo.com',
    commercialUse: false,
    notes: 'Free API tier is for non-commercial use (<10,000 calls/day). Commercial use requires self-hosted open data or paid API plan.',
  },
  'photon-osm': {
    id: 'photon-osm',
    name: 'Photon Geocoder (Komoot)',
    provider: 'Komoot / OpenStreetMap',
    license: 'ODbL 1.0',
    licenseUrl: 'https://www.openstreetmap.org/copyright',
    attribution: 'Search © OpenStreetMap contributors (via Photon)',
    url: 'https://photon.komoot.io',
    commercialUse: true,
    notes: 'Public instance fair use: debounce 400ms, min 3 chars.',
  },
  'nominatim-osm': {
    id: 'nominatim-osm',
    name: 'Nominatim Geocoder',
    provider: 'OpenStreetMap Foundation',
    license: 'ODbL 1.0',
    licenseUrl: 'https://operations.osmfoundation.org/policies/nominatim/',
    attribution: 'Search © OpenStreetMap contributors (via Nominatim)',
    url: 'https://nominatim.openstreetmap.org',
    commercialUse: true,
    notes: 'Strict policy: max 1 req/s, no autocomplete, explicit Enter search only, cache results.',
  },
  'rlp-alkis-parcels': {
    id: 'rlp-alkis-parcels',
    name: 'Rhineland-Palatinate Official Cadastre (ALKIS)',
    provider: 'LVermGeo Rheinland-Pfalz',
    license: 'Data licence Germany – attribution – Version 2.0 (dl-de/by-2-0)',
    licenseUrl: 'https://www.govdata.de/dl-de/by-2-0',
    attribution: '© GeoBasis-DE / LVermGeoRP (dl-de/by-2-0)',
    url: 'https://lvermgeo.rlp.de',
    commercialUse: true,
  },
  'lu-cadastre-parcels': {
    id: 'lu-cadastre-parcels',
    name: 'Luxembourg Official Cadastre (PCN)',
    provider: 'Administration du cadastre et de la topographie (ACT) Luxembourg',
    license: 'CC0 1.0 Universal',
    licenseUrl: 'https://data.public.lu/en/datasets/parcelles-cadastrales-wfs/',
    attribution: 'Cadastre: ACT Luxembourg (data.public.lu, CC0)',
    url: 'https://data.public.lu',
    commercialUse: true,
  },
  'eox-sentinel2-2016': {
    id: 'eox-sentinel2-2016',
    name: 'EOX Sentinel-2 Cloudless (2016)',
    provider: 'EOX IT Services GmbH / Copernicus Sentinel',
    license: 'CC BY 4.0',
    licenseUrl: 'https://cloudless.eox.at/license',
    attribution: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)',
    url: 'https://cloudless.eox.at',
    commercialUse: true,
  },
  'eox-sentinel2-latest': {
    id: 'eox-sentinel2-latest',
    name: 'EOX Sentinel-2 Cloudless (2018–2024)',
    provider: 'EOX IT Services GmbH / Copernicus Sentinel',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://cloudless.eox.at/license-non-commercial',
    attribution: 'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data)',
    url: 'https://cloudless.eox.at',
    commercialUse: false,
    notes: 'Non-commercial only. Switch to 2016 layer for commercial use.',
  },
};

export function getAttributionsForSources(sourceIds: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of sourceIds) {
    const src = DATA_SOURCES[id];
    if (src && !seen.has(src.attribution)) {
      seen.add(src.attribution);
      result.push(src.attribution);
    }
  }
  return result;
}
