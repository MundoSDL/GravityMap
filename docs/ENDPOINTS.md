# GravityMap — Verified External Endpoints (`docs/ENDPOINTS.md`)

Verified on **2026-11-05** using `scripts/verify-endpoints.mjs` and `curl` with `Origin: http://localhost:5173`.

---

## 1. Summary Table

| Service / Dataset | Endpoint URL | HTTP Status | CORS (`Access-Control-Allow-Origin`) | Range Support (`Accept-Ranges`) | Content-Type | Proxy Needed? |
|---|---|---|---|---|---|---|
| **OpenFreeMap — Positron** | `https://tiles.openfreemap.org/styles/positron` | `200 OK` | `*` | — | `application/json` | No |
| **OpenFreeMap — Bright** | `https://tiles.openfreemap.org/styles/bright` | `200 OK` | `*` | — | `application/json` | No |
| **OpenFreeMap — Dark** | `https://tiles.openfreemap.org/styles/dark` | `200 OK` | `*` | — | `application/json` | No |
| **OpenFreeMap — Liberty** | `https://tiles.openfreemap.org/styles/liberty` | `200 OK` | `*` | — | `application/json` | No |
| **OpenFreeMap Planet TileJSON** | `https://tiles.openfreemap.org/planet` | `200 OK` | `*` | — | `application/json` | No |
| **Overture S3 Bucket Listing** | `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=tiles/&delimiter=/` | `200 OK` | `*` | — | `application/xml` | No |
| **Overture PMTiles — `buildings`** | `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-10-21.0/buildings.pmtiles` | `206 Partial Content` | `*` | `bytes` | `application/octet-stream` | No |
| **Overture PMTiles — `transportation`** | `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-10-21.0/transportation.pmtiles` | `206 Partial Content` | `*` | `bytes` | `application/octet-stream` | No |
| **Overture PMTiles — `base`** | `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-10-21.0/base.pmtiles` | `206 Partial Content` | `*` | `bytes` | `application/octet-stream` | No |
| **Overture PMTiles — `places`** | `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-10-21.0/places.pmtiles` | `206 Partial Content` | `*` | `bytes` | `application/octet-stream` | No |
| **AWS Terrain Tiles (Terrarium)** | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` | `200 OK` | `*` (on `GET`) | `bytes` | `image/png` | No |
| **Open-Meteo Archive API** | `https://archive-api.open-meteo.com/v1/archive` | `200 OK` | `*` | — | `application/json; charset=utf-8` | No |
| **Photon Geocoder** | `https://photon.komoot.io/api/?q=...&limit=5` | `200 OK` | `*` | — | `application/json` | No |
| **Nominatim Geocoder** | `https://nominatim.openstreetmap.org/search?format=jsonv2&q=...` | `200 OK` | `*` | `bytes` | `application/json; charset=utf-8` | No |
| **RLP ALKIS WFS (Cadastre)** | `https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi?SERVICE=WFS&REQUEST=GetCapabilities` | `200 OK` | `*` | — | `text/xml; charset=UTF-8` | Optional (CORS `*` verified, proxy kept as fallback) |
| **Earth Search STAC (Sentinel-2 L2A)** | `https://earth-search.aws.element84.com/v1/search` (POST) | `200 OK` | `*` | — | `application/geo+json` | No |
| **Sentinel-2 L2A COGs** | `https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/…/B04.tif` | `206 Partial Content` | `*` | `bytes` | `image/tiff; application=geotiff; profile=cloud-optimized` | No |
| **Planetary Computer token (ESA WorldCover)** | `https://planetarycomputer.microsoft.com/api/sas/v1/token/esa-worldcover` | `200 OK` | `*` | — | `application/json` | No |
| **Planetary Computer STAC (Landsat C2 L2)** | `https://planetarycomputer.microsoft.com/api/stac/v1/search` (POST) | `200 OK` | `*` | — | `application/geo+json` | No |
| **Landsat C2 L2 COGs (Azure)** | `https://landsateuwest.blob.core.windows.net/landsat-c2/level-2/standard/oli-tirs/…_ST_B10.TIF?<token>` (token from `…/api/sas/v1/token/landsat-c2-l2`) | `206` with token | requesting origin echoed (preflight allows `range`) | `bytes` | `image/tiff` | No |
| **ESA WorldCover COGs (Azure)** | `https://ai4edataeuwest.blob.core.windows.net/esa-worldcover/v200/2021/map/ESA_WorldCover_10m_2021_v200_N48E006_Map.tif?<token>` | `206` with token, `409` without | `*` (preflight allows `range`) | `bytes` | `image/tiff` | No |
| **EOX Sentinel-2 Cloudless WMTS** | `https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml` | `200 OK` | Mirrors `Origin` (`http://localhost:5173`) | — | `application/xml` | No |

---

## 2. Detailed Verification Findings

### 2.1 Overture Maps Releases (`overturemaps-extras-us-west-2`)
- **Releases change.** Overture keeps only the newest two or three tile releases on S3 and deletes older ones (checked 2026-12-27: only `2026-11-18.0` and `2026-12-16.0` remained; `2026-10-21.0` and `2026-09-23.1` returned 404). The app lists `tiles/` in the bucket at run time (`src/data/overture.ts`) and uses the newest release; the names in code are only a last resort.
- **Listing:** `GET https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=tiles/&delimiter=/` returns `200` with `Access-Control-Allow-Origin: *`.
- **Direct Browser Access:** Returns `206 Partial Content` with `Access-Control-Allow-Origin: *` and `Accept-Ranges: bytes`. No self-hosted regional extract is required unless offline/custom caching is desired.
- **Archive Sizes (`2026-10-21.0`, from the first check; releases since are similar):**
  - `buildings.pmtiles`: `180,679,746,134` bytes (~180.7 GB)
  - `transportation.pmtiles`: `134,164,852,457` bytes (~134.2 GB)
  - `base.pmtiles`: `191,739,583,566` bytes (~191.7 GB)
  - `places.pmtiles`: `19,931,249,047` bytes (~19.9 GB)

### 2.2 OpenFreeMap Vector Tiles
- **TileJSON (`https://tiles.openfreemap.org/planet`):**
  - Returns `tilejson: "3.0.0"`
  - Current planet build template: `https://tiles.openfreemap.org/planet/20261101_080013_pt/{z}/{x}/{y}.pbf`
  - Includes standard OpenMapTiles layers (`building`, `transportation`, `water`, `waterway`, `landuse`, `landcover`, `park`, `place`, `poi`, `boundary`).
  - v0.9.0 tile sub-layers read these attribute values, checked on live tiles (2026-12-04): `transportation.class` (motorway, trunk, primary, secondary, tertiary, minor, service, path, track, rail, transit, ferry, aerialway, …) with `subclass`, `brunnel` (bridge/tunnel) and `ramp`; `water.class` (ocean, river, lake, pond, dock, swimming_pool); `waterway.class` (river, canal, stream, drain, ditch); `landcover.class` (grass, wood, wetland, farmland, sand, ice) and `subclass` (park, garden, recreation_ground); `landuse.class` (railway, cemetery, pitch, playground, stadium); `park.class` (nature_reserve, national_park, protected_area); `boundary.admin_level`; `place`, `transportation_name`, `water_name` with `name` / `name:latin`.
- **Fonts (`https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf`):** `200 OK`, `application/x-protobuf` for `Noto Sans Regular/0-255.pbf` (2026-12-04). Used for the tile labels on the blank diagram basemap, which otherwise has no glyphs.

### 2.2b Overture places and infrastructure (v0.10.0)
- **`places.pmtiles`** (checked 2026-12-05, release `2026-10-21.0`): one layer `place`, z14 only. Fields used: `@name`, `names` (JSON, `primary`), `taxonomy` (JSON: `primary` and `hierarchy`, top level first, e.g. `health_care > outpatient_care_facility > dental_clinic`), `basic_category`, `confidence` (0–1), `operating_status` (`open`, `permanently_closed`, `temporarily_closed`, often missing), `id`. Around Trier five z14 tiles held about 4,200 places; the top levels seen were `services_and_business`, `shopping`, `health_care`, `food_and_drink`, `lifestyle_services`, `community_and_government`, `arts_and_entertainment`, `travel_and_transportation`, `education`, `sports_and_recreation`, `cultural_and_historic`, `lodging`, `geographic_entities`. GravityMap keeps places with confidence ≥ 0.5 that are not closed.
- **`base.pmtiles`, layer `infrastructure`** (z13 only): `subtype` / `class` pairs used are `power` (`power_line`, `minor_line`, `cable`, `power_tower`, `power_pole`, `portal`, `catenary_mast`, `substation`, `transformer`, `generator`, `plant`), `communication` (`communication_tower`, `mobile_phone_tower`), `utility` (`utility_pole`, `storage_tank`, `reservoir_covered`) and `transit` (`bus_stop`, `bus_station`, `railway_station`, `railway_halt`, …). From OpenStreetMap (ODbL). These replace the Overpass query the plan first named: the Overpass API could not be reached from the build environment, and this needs no new host.

### 2.2c Satellite layers (v0.13.0)
Checked 2026-12-07 from the build environment, with an `Origin` header and a CORS preflight for the `range` header.
- **Vegetation (NDVI), Sentinel-2 L2A.** Earth Search (Element 84) finds scenes: `POST /v1/search` with `collections: ["sentinel-2-l2a"]`, `bbox`, `datetime`, `query: {"eo:cloud_cover": {"lt": 20}}` and newest first. Each item has COG assets `red` (B04, 10 m), `nir` (B08, 10 m) and `scl` (scene classification, 20 m) on `sentinel-cogs.s3.us-west-2.amazonaws.com`, all CORS `*` with range reads. Items give `proj:epsg` (or `proj:code`) for the UTM zone. Their `raster:bands` say `scale 0.0001, offset -0.1`, but in the late-2026 scenes tried around Trier the numbers do not carry the +1000 offset (red values down to 332), so GravityMap applies the offset only when every value could carry it. Licence: Copernicus Sentinel data, free, full and open.
- **Land cover, ESA WorldCover 2021 v200 (10 m, CC BY 4.0).** The copy on AWS (`esa-worldcover.s3.eu-central-1.amazonaws.com`) answers range requests but sends no CORS headers (preflight `403`), so a browser cannot read it. The Planetary Computer copy on Azure (`ai4edataeuwest.blob.core.windows.net`) allows CORS with `range`, and needs a SAS token from the free, anonymous token service (no account or key; the token lasts about an hour and is cached in the worker). Tiles are 3°×3°, named by their south-west corner (`N48E006`), in EPSG:4326 at 1/12000°.
- **Surface temperature, Landsat 8/9 Collection 2 Level-2 (v0.15.0, public domain).** Checked 2026-12-08. Planetary Computer's STAC API (`POST /api/stac/v1/search`, collection `landsat-c2-l2`, `query: {"eo:cloud_cover": {"lt": 20}, "platform": {"in": ["landsat-8", "landsat-9"]}}`) returns items whose `lwir11` asset is the surface temperature band (`ST_B10`, uint16, kelvin = value × 0.00341802 + 149, 30 m grid; nodata 0) and `qa_pixel` the QA bits (fill, dilated cloud, cirrus, cloud, shadow, snow = bits 0–5). Items give `proj:code` (`EPSG:326xx`; Landsat uses northern UTM zones everywhere). Files are on `landsateuwest.blob.core.windows.net`, which answers a CORS preflight for `range` by echoing the requesting origin, and need a SAS token from `/api/sas/v1/token/landsat-c2-l2` (free, anonymous). Earth Search lists the same scenes but on the requester-pays `usgs-landsat` bucket, so it can't be used. Tried around Trier (scene of 11 Aug 2026) and Amman (25 Aug 2026).
- **Not added, and why**:
  - *Flood hazard, JRC CEMS-GloFAS global river flood maps* (`jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/CEMS-GLOFAS/flood_hazard/`): licence passes (CC BY 4.0, `copyright.txt`), files are internally tiled 256×256 float32 GeoTIFFs (10° tiles, e.g. `RP100/ID114_N50_W0_RP100_depth.tif`, 12 MB), but the server sends no CORS headers, so a browser cannot read them.
  - *Population, JRC GHSL GHS-POP R2023A*: same server, no CORS, and the files are zipped.
  - *Tree canopy height, Meta / WRI* (`dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/<quadkey>.tif`): range reads work, but no CORS (preflight `403`).
  - These three could come through the repo's optional CORS proxy (`proxy/`) if it is deployed and forwards range requests.

### 2.2d Overture building attributes, and Esri tiles for roof colours (v0.19.0)
Checked 2026-12-09 with `node scripts/check-overture-attributes.mjs --lat <lat> --lon <lon>` (release `2026-10-21.0`, the four z14 tiles around the point, layer `building`).

| Share of buildings with the attribute | Amman (Jabal Amman), 27,580 buildings | Trier, 10,346 | Luxembourg City, 6,903 |
|---|---|---|---|
| `height` | 0.0% | 16.1% | 0.7% |
| `num_floors` | 2.7% | 52.8% | 18.8% |
| `class` / `subtype` | 10.3% / 10.5% | 43.1% / 43.4% | 37.6% / 38.6% |
| `roof_shape` | 0.0% | 51.3% | 1.9% |
| `roof_material`, `roof_color` | 0.0%, 0.0% | 0.2%, 0.6% | 0.1%, 0.6% |
| `facade_material`, `facade_color` | 0.0%, 0.0% | 0.3%, 0.5% | 0.1%, 0.1% |

- Facade and roof material or colour tags are close to empty even in Europe, and absent around Amman. A facade or roof look driven by tags alone would show almost no variety. The values that are present can also be doubtful (Trier's `facade_color` includes `#FF0000` and `#FFFF00`).
- Roof colours therefore come from imagery. The tiles are Esri World Imagery, `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}` (the satellite layer's own source, already in the CSP and the privacy policy). Checked from the build environment on 2026-12-09: `200 OK`, `image/jpeg`, 256 px, and a cross-origin `fetch()` from a page and from a Web Worker works, so no proxy is needed. Zoom 18 is about 0.5 m per pixel at Amman's latitude.
- Licence: see the Esri row in `docs/LICENSES.md`. Roof colours tint the buildings on screen and in screenshots of the 3D view; the 3D model exports (OBJ, GLB, 3DM, SKP, STL) do not carry them.

### 2.2e Weather for thermal comfort (v0.23.0)
Checked 2026-12-10 from the build environment for Amman (31.95, 35.93) and Trier (49.75, 6.64).
- **Open-Meteo Archive API**, the host already used for the wind rose: `GET https://archive-api.open-meteo.com/v1/archive?latitude=…&longitude=…&start_date=2025-01-01&end_date=2025-12-31&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,direct_normal_irradiance,diffuse_radiation,shortwave_radiation,cloud_cover&wind_speed_unit=ms&timezone=auto`. `200 OK` with `Access-Control-Allow-Origin: *`; about 430 kB of JSON for a year. `timezone=auto` returns local clock times for the place's own time zone, so nothing is hard-coded per city. Radiation values are means of the hour before the time stamp; GravityMap averages the stamps either side of a clock hour. Cached in IndexedDB under `gravitymap:climate-v1:` for a year.
- The same request works anywhere ERA5 covers, which is the whole Earth; GravityMap takes the last full calendar year.
- **UTCI** is computed in the browser from the published polynomial (no service). See `docs/LICENSES.md`.

### 2.2f Traffic volume and zoning: global estimates, and what was found for Amman and Trier (v0.24.0)
The two layers work everywhere from data the site already holds, and take official data from a per-place feed where one is registered (`src/data/regional/registry.ts`).
- **Traffic, global answer:** a typical volume band for each road class, read from the roads loaded with the site (OpenStreetMap / Overture). Bands (vehicles a day, both directions): 30,000 or more (motorway), 10,000 to 30,000 (primary), 3,000 to 10,000 (secondary), 1,000 to 3,000 (tertiary), under 1,000 (residential, service). These are typical values for the class, not counts, and the legend says so. A road with an official counting point within 35 m takes the counted band.
- **Zoning, global answer:** the land use mapped in OpenStreetMap / Overture (`landuse`, `green`), sorted into nine zones (residential, mixed, commercial, industrial, civic, green, agricultural, transport, other). It shows how land is used, not what the law allows, and the legend says so. GravityMap does not guess a legal zone.
- **Adding a city or country:** one `zoningFeed(...)` or `trafficFeed(...)` entry in the registry, for an ArcGIS REST layer or a WFS that returns GeoJSON, with the box it covers and a `map` function from its fields to GravityMap's. Before adding: check CORS and the licence, put the origin in `src/data/csp-origins.ts` and the privacy policy, and add the source to `src/data/sources.ts`.
- **Trier (checked 2026-12-10 from the build environment, which reaches only some hosts):** the city's data is under dl-de/by-2.0 (Datenlizenz Deutschland, Namensnennung; credit "© Stadt Trier (year) / dl-de/by-2.0, www.trier.de", marked "Daten bearbeitet" when changed), from the terms on trier.de. Its Geoportal (`geoportal.trier.de`) lists a land-use plan (`fnp`, "Land Use Plan 2030"), development-plan areas (`planungsbereiche`), development plans as raster (`plan_poly`) and special use zones, but serves them through its own session-bound `mod_mapserver/map.php`, not a public OGC address, and its tile server `service.geoportal-trier.de` was not reachable from here. A search result described an INSPIRE record for a Trier "Planungsbereiche" WFS under dl-de/by-2.0; that record and its endpoint could not be opened from here. No Trier traffic-count feed was found. **No Trier feed is registered yet.**
- **Amman:** the Greater Amman Municipality publishes land-use regulations through its "Amman Explorer" site (`ammancitygis.gov.jo`). Searches found no ArcGIS REST or WFS address, no open-data licence and no traffic counts, and the host did not answer from the build environment. **No Amman feed is registered yet.**
- **Germany and Rhineland-Palatinate traffic counts:** BASt publishes national count results (Straßenverkehrszählung 2021) and the state's open-data portal (`open.rlp.de`) lists datasets under dl-de/by-2.0, but no per-section count service with CORS was found. Not registered.

### 2.2g Rain and humidity by month (v1.2.0)
Checked 2026-12-14 from a desktop browser for Amman (31.95, 35.93) and Trier (49.756, 6.641); the build sandbox's shared address was rate limited that day (`429`), so the live answers were read in the browser.
- **Open-Meteo Archive API**, the same host as the wind rose and the thermal comfort weather, daily values this time: `GET https://archive-api.open-meteo.com/v1/archive?latitude=…&longitude=…&start_date=2015-01-01&end_date=2024-12-31&daily=precipitation_sum,temperature_2m_mean,temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean&timezone=auto`. `200 OK` with `Access-Control-Allow-Origin: *`. Ten full years is about 90 kB of JSON; every variable came back with no gaps for both cities. `timezone=auto` returns local calendar days (`Asia/Amman`, `Europe/Berlin`), so nothing is hard-coded per city.
- GravityMap averages the ten years into twelve months: mean monthly rain (and the driest and wettest year of that month), rainy days (a day with 1 mm or more, the WMO convention), mean of the daily mean humidity, and mean temperature, daily maximum and daily minimum. A month of a year counts only when 80 % of its days have a record.
- Cached in IndexedDB under `gravitymap:climate-normals-v1:` for a year, by 0.05° cell. The page policy already allows the host.

### 2.3 AWS Terrain Tiles (Terrarium)
- **Important Caveat:** S3 bucket `elevation-tiles-prod` only returns `Access-Control-Allow-Origin: *` on `GET` requests (`Access-Control-Allow-Methods: GET`), not `HEAD` requests. Both MapLibre `raster-dem` and worker `fetch()` use `GET`, so browser CORS works out of the box.
- Exposed metadata header `x-amz-meta-x-imagery-sources` reports the underlying DEM source per tile (e.g., `eudem/eudem_dem_5deg_n45e005.tif` for Trier).

### 2.4 Open-Meteo Archive API
- Tested query for Trier (`49.756, 6.641`): returns JSON with `hourly.time`, `hourly.wind_speed_10m` (`m/s`), and `hourly.wind_direction_10m` (`°`), plus `elevation` and `timezone: "Europe/Berlin"`.

### 2.5 Geocoders (Photon & Nominatim)
- **Photon (`photon.komoot.io`):** Returns GeoJSON `FeatureCollection` with `properties.name`, `city`, `state`, `country`, `extent` (bbox), and Point `geometry.coordinates`.
- **Nominatim (`nominatim.openstreetmap.org`):** Returns JSON array with `lat`, `lon`, `boundingbox`, `display_name`. Requires descriptive `User-Agent` / `Referer` and strict 1 req/s rate limit.

### 2.6 Rhineland-Palatinate ALKIS WFS
- Endpoint `https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi` responds with WFS 2.0.0 capabilities and `Access-Control-Allow-Origin: *`.
