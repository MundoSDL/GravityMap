// src/data/sources.ts

export type DataSourceId =
  | 'openfreemap'
  | 'overture-buildings'
  | 'overture-transportation'
  | 'overture-base'
  | 'overture-places'
  | 'aws-terrarium'
  | 'open-meteo'
  | 'open-meteo-archive'
  | 'photon-osm'
  | 'nominatim-osm'
  | 'rlp-alkis-parcels'
  | 'rlp-alkis'
  | 'lu-cadastre-parcels'
  | 'lux-cadastre'
  | 'eox-sentinel2-2016'
  | 'eox-sentinel2-latest'
  | 'eox-s2'
  | 'esri-world'
  | 'rlp-dop20'
  | 'dls-jordan-import'
  | 'esa-worldcover'
  | 'sentinel2-l2a'
  | 'landsat-c2-l2';

export interface DataSource {
  id: DataSourceId | string;
  name: string;
  provider: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  url: string;
  commercialUse: boolean;
  commercialUseAllowed?: boolean;
  notes?: string;
  commercialNote?: string;
}

export const DATA_SOURCES: Record<string, DataSource> = {
  'esa-worldcover': {
    id: 'esa-worldcover',
    name: 'ESA WorldCover 2021 (10 m land cover)',
    provider: 'European Space Agency; served by Microsoft Planetary Computer',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    attribution: '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium',
    url: 'https://esa-worldcover.org',
    commercialUse: true,
    commercialUseAllowed: true,
    notes: 'Read from Planetary Computer with its free anonymous access token (no account or key).',
  },
  'sentinel2-l2a': {
    id: 'sentinel2-l2a',
    name: 'Copernicus Sentinel-2 Level-2A (NDVI)',
    provider: 'European Union / ESA Copernicus; Earth Search by Element 84; AWS Open Data',
    license: 'Copernicus Sentinel data terms (free, full and open)',
    licenseUrl: 'https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice',
    attribution: 'Contains modified Copernicus Sentinel data (Sentinel-2 L2A via Earth Search)',
    url: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
    commercialUse: true,
    commercialUseAllowed: true,
  },
  'landsat-c2-l2': {
    id: 'landsat-c2-l2',
    name: 'Landsat 8/9 Collection 2 Level-2 surface temperature',
    provider: 'U.S. Geological Survey / NASA; served by Microsoft Planetary Computer',
    license: 'Public domain (USGS)',
    licenseUrl: 'https://www.usgs.gov/information-policies-and-instructions/crediting-usgs',
    attribution: 'Landsat-8/9 image courtesy of the U.S. Geological Survey',
    url: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2',
    commercialUse: true,
    commercialUseAllowed: true,
    notes: 'Read from Planetary Computer with its free anonymous access token (no account or key).',
  },
  'openfreemap': {
    id: 'openfreemap',
    name: 'OpenFreeMap Basemap & Vector Tiles',
    provider: 'OpenFreeMap / OpenMapTiles / OpenStreetMap',
    license: 'ODbL 1.0 / CC BY 4.0 (style)',
    licenseUrl: 'https://openfreemap.org',
    attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
    url: 'https://tiles.openfreemap.org',
    commercialUse: true,
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: false,
    notes:
      'Free API tier is for non-commercial use (<10,000 calls/day). Commercial use requires self-hosted open data or paid API plan.',
    commercialNote:
      'Free API tier is for non-commercial use (<10,000 calls/day). Commercial use requires self-hosted open data or paid API plan.',
  },
  'open-meteo-archive': {
    id: 'open-meteo-archive',
    name: 'Open-Meteo Historical Weather API (ERA5)',
    provider: 'Open-Meteo.com / Copernicus ERA5',
    license: 'CC BY 4.0 (API free for non-commercial use)',
    licenseUrl: 'https://open-meteo.com/en/terms',
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)',
    url: 'https://open-meteo.com',
    commercialUse: false,
    commercialUseAllowed: false,
    notes:
      'Free API tier is for non-commercial use (<10,000 calls/day). Commercial use requires self-hosted open data or paid API plan.',
    commercialNote:
      'Free API tier is for non-commercial use (<10,000 calls/day). Commercial use requires self-hosted open data or paid API plan.',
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
  },
  'rlp-alkis': {
    id: 'rlp-alkis',
    name: 'Rhineland-Palatinate Official Cadastre (ALKIS)',
    provider: 'LVermGeo Rheinland-Pfalz',
    license: 'Data licence Germany – attribution – Version 2.0 (dl-de/by-2-0)',
    licenseUrl: 'https://www.govdata.de/dl-de/by-2-0',
    attribution: '© GeoBasis-DE / LVermGeoRP (dl-de/by-2-0)',
    url: 'https://lvermgeo.rlp.de',
    commercialUse: true,
    commercialUseAllowed: true,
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
    commercialUseAllowed: true,
  },
  'lux-cadastre': {
    id: 'lux-cadastre',
    name: 'Luxembourg Official Cadastre (PCN)',
    provider: 'Administration du cadastre et de la topographie (ACT) Luxembourg',
    license: 'CC0 1.0 Universal',
    licenseUrl: 'https://data.public.lu/en/datasets/parcelles-cadastrales-wfs/',
    attribution: 'Cadastre: ACT Luxembourg (data.public.lu, CC0)',
    url: 'https://data.public.lu',
    commercialUse: true,
    commercialUseAllowed: true,
  },
  'eox-sentinel2-2016': {
    id: 'eox-sentinel2-2016',
    name: 'EOX Sentinel-2 Cloudless (2016)',
    provider: 'EOX IT Services GmbH / Copernicus Sentinel',
    license: 'CC BY 4.0',
    licenseUrl: 'https://cloudless.eox.at/license',
    attribution:
      'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)',
    url: 'https://cloudless.eox.at',
    commercialUse: true,
    commercialUseAllowed: true,
  },
  'eox-sentinel2-latest': {
    id: 'eox-sentinel2-latest',
    name: 'EOX Sentinel-2 Cloudless (2018–2024)',
    provider: 'EOX IT Services GmbH / Copernicus Sentinel',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://cloudless.eox.at/license-non-commercial',
    attribution:
      'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data)',
    url: 'https://cloudless.eox.at',
    commercialUse: false,
    commercialUseAllowed: false,
    notes: 'Non-commercial only. Switch to 2016 layer for commercial use.',
    commercialNote: 'Non-commercial only. Switch to 2016 layer for commercial use.',
  },
  'eox-s2': {
    id: 'eox-s2',
    name: 'EOX Sentinel-2 Cloudless (10m Open)',
    provider: 'EOX IT Services GmbH / Copernicus Sentinel',
    license: 'CC BY 4.0',
    licenseUrl: 'https://cloudless.eox.at/license',
    attribution: 'Sentinel-2 cloudless by EOX — CC BY 4.0',
    url: 'https://cloudless.eox.at',
    commercialUse: true,
    commercialUseAllowed: true,
  },
  'esri-world': {
    id: 'esri-world',
    name: 'Esri World Imagery (Maxar High-Res)',
    provider: 'Esri / Maxar / Earthstar Geographics',
    license: 'Esri Master License Agreement (Free Academic / Non-Commercial & OSM Derived Viewing)',
    licenseUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement',
    attribution:
      'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
    commercialUse: false,
    commercialUseAllowed: false,
    notes:
      'Switch to EOX Sentinel-2 (2016 CC BY 4.0) or licensed aerial imagery for commercial deployment.',
    commercialNote:
      'Switch to EOX Sentinel-2 (2016 CC BY 4.0) or licensed aerial imagery for commercial deployment.',
  },
  'rlp-dop20': {
    id: 'rlp-dop20',
    name: 'Rhineland-Palatinate DOP20 Aerial Orthophotos (20 cm)',
    provider: 'LVermGeo Rheinland-Pfalz',
    license: 'Data licence Germany – attribution – Version 2.0 (dl-de/by-2-0)',
    licenseUrl: 'https://www.govdata.de/dl-de/by-2-0',
    attribution: '© GeoBasis-DE / LVermGeoRP — dl-de/by-2-0',
    url: 'https://geo4.service24.rlp.de/wms/rp_dop20.fcgi',
    commercialUse: true,
    commercialUseAllowed: true,
  },
  'dls-jordan-import': {
    id: 'dls-jordan-import',
    name: 'Imported Cadastral Parcels (GeoJSON / DXF / JTM EPSG:28193)',
    provider: 'User-imported Cadastral Data (DLS Jordan / Municipal GIS)',
    license: 'User-supplied Cadastral Data',
    licenseUrl: 'https://www.dls.gov.jo',
    attribution: 'User-imported cadastral parcel boundaries (DLS Jordan / Municipal GIS)',
    url: 'https://www.dls.gov.jo',
    commercialUse: true,
    commercialUseAllowed: true,
  },
};

export function getSourceMetadata(id: DataSourceId | string): DataSource | undefined {
  return DATA_SOURCES[id];
}

/**
 * Returns each registered data source once. `DATA_SOURCES` keeps legacy alias
 * keys (e.g. `open-meteo` / `open-meteo-archive`) that describe the same
 * dataset, so listing `Object.values(DATA_SOURCES)` directly shows duplicates.
 */
export function getUniqueDataSources(): DataSource[] {
  const seen = new Set<string>();
  const result: DataSource[] = [];
  for (const src of Object.values(DATA_SOURCES)) {
    const key = `${src.name}|${src.provider}|${src.license}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(src);
    }
  }
  return result;
}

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

/** Map credit (HTML), shown when the app adds the tiles itself (the blank diagram basemap). */
export const OPENFREEMAP_MAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

/** Map credit for the facilities, businesses and utilities layers (v0.10.0). */
export const OVERTURE_PLACES_MAP_ATTRIBUTION =
  '<a href="https://docs.overturemaps.org/attribution" target="_blank" rel="noopener">© Overture Maps Foundation</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';

/** Map credit for the land cover layer (v0.13.0). */
export const WORLDCOVER_MAP_ATTRIBUTION =
  '<a href="https://esa-worldcover.org" target="_blank" rel="noopener">© ESA WorldCover project 2021</a>';

/** Map credit for the surface temperature layer (v0.15.0). */
export const LANDSAT_MAP_ATTRIBUTION =
  '<a href="https://www.usgs.gov/landsat-missions" target="_blank" rel="noopener">Landsat image courtesy of the U.S. Geological Survey</a>';

/** Map credit for the vegetation layer (v0.13.0), with the year of the scene. */
export function sentinelMapAttribution(year: string): string {
  return `<a href="https://sentinels.copernicus.eu" target="_blank" rel="noopener">Contains modified Copernicus Sentinel data ${year}</a>`;
}
