# GravityMap — Licenses & Attribution Reference

**GravityMap's own code** is licensed under the GNU AGPL-3.0 (from v0.27.0; earlier versions were MIT). The name, logo and gravity-map.com are reserved; see `NOTICE`. The tables below cover what GravityMap uses.

All libraries and datasets used in GravityMap are free to run (no paid services) and use permissive open-source or open-data licences.

---

## 1. Software Libraries

| Package | License | Role |
|---|---|---|
| `preact` / `@preact/signals` | MIT | UI rendering & reactive state stores |
| `vite` / `@preact/preset-vite` | MIT | Build system & dev server |
| `typescript` | Apache-2.0 | Static type checking |
| `maplibre-gl` | BSD-3-Clause | 2D WebGL2 vector/raster map engine |
| `@mapbox/mapbox-gl-rtl-text` | BSD-2-Clause | Self-hosted MapLibre plugin that shapes Arabic/Hebrew map labels right-to-left (lazy-loaded) |
| `pmtiles` | BSD-3-Clause | HTTP range-request PMTiles reader & MapLibre protocol |
| `@mapbox/vector-tile` + `pbf` | BSD-3-Clause | Decoding Mapbox Vector Tiles in Web Workers |
| `terra-draw` + `terra-draw-maplibre-gl-adapter` | MIT | Interactive polygon, rectangle, and circle drawing |
| `@turf/area`, `@turf/bbox`, `@turf/centroid`, `@turf/circle`, `@turf/boolean-intersects` | MIT | Spatial measurements & bounding geometry |
| `polygon-clipping` | MIT | Polygon union/intersection for tile stitching & shadows |
| `earcut` | ISC | Fast polygon triangulation for 3D roofs/caps |
| `delaunator` | ISC | 2D Delaunay triangulation |
| `d3-contour` | ISC | Marching squares elevation & sun-hours contour generation |
| `proj4` | MIT | Coordinate projection between WGS84 and local UTM |
| `suncalc` | BSD-2-Clause | Solar altitude, azimuth, sunrise, and sunset calculation |
| `@photostructure/tz-lookup` | CC0-1.0 / MIT | Coordinate-to-IANA timezone lookup |
| `three` | MIT | 3D site model rendering, shadow maps, OBJ/STL/GLTF exporters |
| `comlink` | Apache-2.0 | Typed RPC communication with Web Workers |
| `idb-keyval` | ISC | IndexedDB persistence for projects and tile caches |
| `jspdf` + `svg2pdf.js` | MIT | Vector PDF and multi-page Site Report generation |
| `rhino3dm` | MIT | OpenNURBS (.3dm) WebAssembly exporter |
| `openskp` | MIT | SketchUp (.skp) exporter |
| `fflate` | MIT | Fast browser ZIP compression for multi-file exports |
| `lucide-preact` | ISC | UI icons |
| `vitest` / `@playwright/test` | MIT / Apache-2.0 | Unit and end-to-end testing |
| `@maplibre/maplibre-gl-style-spec` (dev only, already installed by `maplibre-gl`) | ISC | Unit tests check map style expressions against MapLibre's own parser |
| `eslint` / `prettier` | MIT | Code linting and formatting |

---

### Fonts

| Font | License | Role |
|---|---|---|
| Montserrat 400 and 500, Latin subset (`public/fonts/`, from the GravityMap UI design system) | SIL Open Font License 1.1 | Welcome screen typeface, self-hosted (no font CDN); also embedded (static 400 and 500 instances as base64 TTF, `src/report/fonts-data.ts`) in the site report PDF, which the OFL allows |
| Manrope 600, Latin subset (`public/fonts/`, from Fontsource `@fontsource/manrope`) | SIL Open Font License 1.1 | The "GravityMap" name beside the logo rings (the wordmark): top bar, welcome screen, guide and legal pages, self-hosted (no font CDN); also embedded (static TTF as base64, `src/report/fonts-data.ts`) for the name in the site report's sheet header, which the OFL allows |

## 2. Datasets & Public APIs

| Source ID | Dataset / Service | License | Required Attribution | Commercial Use |
|---|---|---|---|---|
| `openfreemap` | OpenFreeMap vector tiles & styles | ODbL 1.0 / CC BY 4.0 | `OpenFreeMap © OpenMapTiles Data from OpenStreetMap` | Yes |
| `overture-buildings` | Overture Maps (`buildings` theme) | ODbL 1.0 | `© OpenStreetMap contributors, Overture Maps Foundation` | Yes (keep attribution) |
| `overture-transportation` | Overture Maps (`transportation` theme) | ODbL 1.0 | `© OpenStreetMap contributors, Overture Maps Foundation` | Yes (keep attribution) |
| `overture-base` | Overture Maps (`base` theme) | ODbL 1.0 | `© OpenStreetMap contributors, Overture Maps Foundation` | Yes (keep attribution) |
| `overture-places` | Overture Maps (`places` theme) | CDLA-Permissive-2.0 | `© Overture Maps Foundation (CDLA-Permissive-2.0)` | Yes |
| `aws-terrarium` | AWS Terrain Tiles (Terrarium PNG) | Multiple Open Data (SRTM, EU-DEM, USGS 3DEP) | `Terrain Tiles: Mapzen / AWS Open Data, sources incl. SRTM, EU-DEM, USGS 3DEP` | Yes |
| `open-meteo` | Open-Meteo Historical Weather API (wind rose, and since v0.23.0 the hourly weather for thermal comfort) | CC BY 4.0 (data); API free for non-commercial | `Weather data by Open-Meteo.com (CC BY 4.0)` | **No** (free API tier is non-commercial; see commercial switches below) |
| `utci` | Universal Thermal Climate Index (Bröde et al. 2012, *Int. J. Biometeorol.* 56, 481–494; utci.org) | Published scientific method; polynomial coefficients as in the MIT-licensed pythermalcomfort (checked against it) | `UTCI: Bröde et al. (2012)` | Yes |
| `photon-osm` | Photon Geocoder (Komoot) | ODbL 1.0 | `Search © OpenStreetMap contributors (via Photon)` | Yes (low-volume fair use) |
| `nominatim-osm` | Nominatim Geocoder | ODbL 1.0 | `Search © OpenStreetMap contributors (via Nominatim)` | Yes (strict 1 req/s, no autocomplete) |
| `rlp-alkis-parcels` | Rhineland-Palatinate ALKIS WFS | dl-de/by-2-0 | `© GeoBasis-DE / LVermGeoRP (dl-de/by-2-0)` | Yes |
| `lu-cadastre-parcels` | Luxembourg Cadastre Parcels (PCN) | CC0 1.0 | `Cadastre: ACT Luxembourg (data.public.lu, CC0)` | Yes |
| `esri-world` | Esri World Imagery (Maxar, Earthstar Geographics) | Esri Master License Agreement (listed in `src/data/sources.ts` as free for academic / non-commercial and OSM-derived viewing) | `Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community` | **No, not confirmed.** Not a permissive licence. The satellite layer already exports as an image; the roof-colour tint (v0.19.0) is on screen and in screenshots of the 3D view, and the 3D model exports (OBJ, GLB, 3DM, SKP, STL) do not carry it. Replace with an open orthophoto before any commercial use. |
| `eox-sentinel2-2016` | EOX Sentinel-2 Cloudless 2016 | CC BY 4.0 | `EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)` | Yes |
| `eox-sentinel2-latest` | EOX Sentinel-2 Cloudless 2018+ | CC BY-NC-SA 4.0 | `EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data)` | **No** (use 2016 layer for commercial) |

---

## 3. Commercial-Use Switches

If GravityMap is ever deployed commercially (charging users or showing advertisements):
1. **Open-Meteo API:** Switch to a paid Open-Meteo commercial API key or read ERA5 open data files directly.
2. **EOX Imagery:** Default to `eox-sentinel2-2016` (CC BY 4.0) instead of 2018–2025 layers (CC BY-NC-SA 4.0).
3. **Photon / Nominatim:** Self-host a Photon instance rather than relying on public community instances.

## 4. Esri World Imagery: on screen only (checked 2026-12-09)

Esri's terms summary (April 2025) allows offline use only through Esri Content Packages and forbids systematically harvesting or redistributing basemap tiles and downloading or self-hosting Esri content. Product terms (November 2026) bar exporting volumes of basemap tiles. So GravityMap:
- shows Esri imagery on the map only; no export contains basemap imagery, and the export dialog says so;
- keeps Esri tiles in memory for the open tab only, never in IndexedDB (`src/map/satellite-tile-cache.ts`);
- stores EOX and RLP imagery on the device (open licences).
Sources: https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf and https://www.esri.com/content/dam/esrisites/en-us/media/legal/product-specific-terms-of-use/e300.pdf. Not legal advice; re-check before any commercial deployment.
