# GravityMap — Architecture Overview

GravityMap is a free, open-source, zero-running-cost architectural site-analysis tool that runs entirely in the browser, backed by public open datasets and optional free-tier edge CORS proxying for government cadastre services.

```
User draws site boundary
      │
      ▼
Source registry (src/data/registry.ts) ──► picks the best adapter per layer for the site's location
      │
      ├── Overture PMTiles (public S3)        buildings, roads, land use
      ├── OpenFreeMap vector tiles             basemap + OSM context layers
      ├── AWS Terrarium elevation tiles        terrain (DEM)
      ├── Open-Meteo archive API               wind
      ├── Government WFS (via CORS proxy)      parcels, official buildings
      └── Optional: EOX imagery, Meta canopy, WorldPop
      │
      ▼
Adapters (in Web Workers) ──► normalize to one schema, stitch tile fragments, clip to site + buffer
      │
      ▼
Site model (in-memory, WGS84 + local metric UTM coordinates)
      │
      ├── Analysis: shadows, sun-hours, contours, slope, wind rose
      ├── Render 2D: MapLibre layers styled by the active style preset
      ├── Render 3D: Three.js scene from the same site model
      └── Export: SVG · PNG · PDF · DXF · OBJ · STL · GLB · 3DM · SKP · report PDF
      │
      ▼
Project saved to IndexedDB, exportable as a .gravitymap.json / .opensite.json file
```

## Key Design Decisions

1. **Single Source of Truth (`SiteModel`):** Map layers, the 3D scene, solar/wind/terrain analyses, and all CAD/3D exporters read strictly from the normalized `SiteModel`. Exporters never re-fetch network data or read from MapLibre-rendered features.
2. **Local Metric Coordinate Frame:** Features are stored in WGS84 (`EPSG:4326`) and projected via `proj4` to the site centroid's UTM zone (`EPSG:326xx` / `327xx`), offset by the integer-rounded centroid origin so all CAD/3D coordinates are small, accurate meters.
3. **Off-Main-Thread Processing:** Heavy vector decoding, polygon stitching (`polygon-clipping`), DEM raster processing, shadow sweeping, and file serialization run in dedicated Web Workers via `comlink`.
4. **Zero-Cost & Open Data:** All libraries use permissive open-source licenses (MIT, BSD, ISC, Apache-2.0), and every dataset is tracked in `src/data/sources.ts` with mandatory attribution in both the UI and exports.

## Site report pages (`src/report/`)

The site report PDF is a list of pages, not one long function. Each page is a module in `src/report/pages/` that calls `registerReportPage({ id, order, title, sources?, availability?, prepare?, render })` when it is imported; `pages/index.ts` imports the built-ins, so adding a page means one new file and one import line.

- **Order and sheet codes.** Pages are sorted by `order` (the built-ins use 100, 200 … 1200; use a number in between to slot a new page in). Sheet codes `A-01…A-nn`, the page total, the contents list on the cover and the "Used on pages" column of the sources page all come from the resulting plan, so none of them is hard-coded.
- **Studies that are not run.** `availability(ctx)` returns `null` when the page can be drawn, or `{ reason, hint }` when its input is missing; the page then becomes a "Not run" sheet that says how to run it (`missingPages: 'omit'` drops such pages instead). `prepare(ctx)` is async and may compute or fetch; if it throws, the page also becomes a "Not run" sheet. An error inside `render` is caught per page and never loses the others.
- **Results from studies.** A panel publishes what it computed with `publishReportResult(KEY, siteId, value)` (`src/report/results.ts`); `src/ui/report-input.ts` collects them when the report is made, and a page reads them with `ctx.result(KEY)`. Keys are typed (`resultKey<T>(name)`). Nothing is stored in the project file.
- **Look.** Colours and geometry are in `style.ts` (the app's design tokens and analysis colour ramps), drawing helpers in `draw.ts`, `maps.ts` and `charts.ts`, the page header and mandatory footer in `frame.ts`. All text goes through `txt()` in `font.ts`, which uses the embedded Montserrat and replaces characters the font lacks.
- **Tests.** `tests/unit/report-pages.test.ts` renders a full sample site (`tests/unit/fixtures/report-site.ts`); `buildReport()` returns the page text, so tests assert on words and not on PDF bytes.
