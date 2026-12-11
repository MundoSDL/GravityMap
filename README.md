<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
  <img src="docs/images/logo.svg" alt="GravityMap logo: three concentric rings in clay red and apricot" width="96" height="96">
</picture>

# GravityMap

**Site analysis for architects, in your browser.**<br>
Draw a site anywhere in the world and get the buildings, terrain, sun, shadows and wind around it, then take it into your CAD or 3D tool.

Free, open source, no account, nothing to install.

[![Open GravityMap](https://img.shields.io/badge/Open%20GravityMap-gravity--map.com-c9572e?style=for-the-badge)](https://gravity-map.com/)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-1e1e1e?style=for-the-badge)](./LICENSE)

[Try it](https://gravity-map.com/) · [User guide](https://gravity-map.com/guide/) · [Changelog](./CHANGELOG.md) · [Architecture](./docs/ARCHITECTURE.md) · [Data licences](./docs/LICENSES.md)

</div>

<br>

<p align="center">
  <img src="docs/images/amman-3d.webp" alt="GravityMap showing a 3D model of Jabal Amman, Jordan, with buildings on the real terrain" width="100%">
  <br>
  <sub>A 300 m site on Jabal Amman, Amman, in the 3D view.</sub>
</p>

## Hello, and welcome

Starting a design on a new site usually means a day of collecting maps, heights, sun angles and wind data before the first sketch. GravityMap does that part for you. Search for a place, draw your site, and a few minutes later you have the surroundings as clean vector drawings, a 3D context model and a set of studies you can read at a glance.

It runs entirely in your browser on open data. There are no API keys, no paid services and no server of our own, so it costs nothing to use and nothing to run. Your projects never leave your computer.

It is built for architecture and urban design students, researchers and practitioners, with extra support for **Europe** (Germany, Luxembourg) and **Jordan**. The pictures on this page show two of those places: Jabal Amman in Amman, and the old town of Trier.

## Try it in a minute

1. **Open [gravity-map.com](https://gravity-map.com/)** and search for a city, an address or a landmark.
2. **Draw your site** as a circle, a rectangle or a polygon, or type its size in metres.
3. **Press "Load site context".** Buildings, streets, water, green space and terrain within 100 m of the site arrive in a few seconds.
4. **Study it.** Turn on shadows, sun hours, wind, walking distances and more, and move the date and time.
5. **Take it with you.** Export SVG, PDF, DXF, Rhino, SketchUp, OBJ, glTF or STL files, or a 12-page site report.

New here? A one-minute tour starts on your first visit, and the [user guide](https://gravity-map.com/guide/) shows every tool with pictures.

## A look around

<table>
  <tr>
    <td width="50%">
      <img src="docs/images/trier-figure-ground.webp" alt="A figure-ground diagram of Trier's old town, buildings in black on white">
      <br><b>Figure-ground diagrams</b><br>
      <sub>Six diagram styles and 24 palettes. The old town of Trier.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/trier-night.webp" alt="The Night diagram style in the dark theme, showing the same part of Trier">
      <br><b>Dark theme and the Night style</b><br>
      <sub>The whole app comes in light and dark. Also in German and Arabic (right to left).</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/amman-shadows.webp" alt="Building shadows on Jabal Amman on 21 December at 15:00">
      <br><b>Sun and shadow</b><br>
      <sub>Shadows for any date and time, with a sun path, sun hours and shade through the day. Amman, 21 December, 15:00.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/trier-shadows.webp" alt="Long winter shadows across Trier's old town on 21 December at 15:00">
      <br><b>Dense old towns too</b><br>
      <sub>The same study in Trier, where the streets stay in shade on a winter afternoon.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/images/amman-wind.webp" alt="A wind rose drawn over the site on Jabal Amman">
      <br><b>Wind</b><br>
      <sub>A 16-direction wind rose from ERA5 data, for the year or each season.</sub>
    </td>
    <td width="50%">
      <img src="docs/images/amman-section.webp" alt="A long section cut through the slope of Jabal Amman, drawn from the map">
      <br><b>Terrain and sections</b><br>
      <sub>Contours, slope and long sections through the ground and the buildings.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/amman-export.webp" alt="The export dialog with SVG, PDF, PNG, DXF, 3DM, SKP, OBJ, STL and GLB formats and a live sheet preview" width="100%">
  <br>
  <sub>Drawings and models for Illustrator, AutoCAD, Rhino, SketchUp and 3D printers, with a live preview of the sheet.</sub>
</p>

<p align="center">
  <img src="docs/images/site-report.webp" alt="Four pages of the 12-page site report: cover, terrain, sun hours and wind" width="100%">
  <br>
  <sub>The 12-page A4 site report, made in one click: cover, key figures, terrain, sun, shade, wind, noise and sources.</sub>
</p>

---

## What it does

### Site and context
- Search for a place, then draw the site as a circle, rectangle or polygon, or type its exact size in metres.
- **Load site context** fetches everything within 100 m of the site: building footprints and heights, roads and rail, water, green space and land use, from Overture Maps.
- Building heights come from measured data where it exists, then floor counts, then typical heights by building type (with Greater Amman typologies inside Jordan). The status bar shows the mix.
- Official cadastral parcels for Rhineland-Palatinate (ALKIS) and Luxembourg, and import of Jordan DLS parcels (`.geojson` / `.dxf` in JTM, EPSG:28193).
- Aerial and satellite backgrounds: Sentinel-2 Cloudless, Esri World Imagery and Rhineland-Palatinate 20 cm orthophotos.
- Coordinates in WGS84 and the site's UTM zone; in Jordan, also Jordan Transverse Mercator.
- The Liberty (3D) map shows the terrain in relief, with an exaggeration setting, and the status bar gives the ground height under the cursor.

### Analysis
| Tool | What you get |
|---|---|
| **Terrain** | Hillshade, contours every 0.5 to 10 m, and slope in four classes |
| **Sun and shadow** | Building shadows for any date and time, sun path diagram, sun hours on a 2 m grid, and "Play the day" |
| **Shade through the day** | Share of open ground in shade at each hour, and a comparison between two times |
| **Facade sunlight** | A rose of direct sun on walls by the direction they face, in kWh/m² |
| **Sky view** | How much sky open ground on the site sees, from 0 to 1 |
| **Wind** | 16-direction wind rose from ERA5 reanalysis, for the year or each season, with the share of calm hours |
| **Thermal comfort** | How comfortable the open ground feels on a hot, cold or typical day, as UTCI (the temperature it feels like), from sun, shade, sky view, ground, trees, wind and humidity; works for any place, the weather is looked up from the site's own location |
| **Traffic noise** | A first estimate of road noise on open ground from the class of each road |
| **Walkshed** | Streets you can reach on foot in 5, 10 and 15 minutes from the middle of the site |
| **Metrics** | Buildings on site, footprint, floor area, floor area ratio, heights, coverage and open ground |

Most results come with a **design note**: a sentence of plain advice, such as where the sheltered side is or which walls need shade. Each analysis tool loads only when you open it.

### Diagrams
- Six diagram styles (Mono Line, Figure-Ground, Soft Context, Night, Heights, Use) and 24 five-colour palettes.
- Hatches and line weights in true paper millimetres.
- A layer list: reorder, rename, recolour, show or hide each layer.
- Save the current look as a diagram preset and apply it again with one click.

### 3D view
- Buildings on the real terrain, lit and shadowed by the sun at the chosen date and time.
- Facade looks: Jordanian white limestone, glass curtain wall, clay massing and wireframe.
- Camera presets: free orbit, true axonometric, one-point and two-point perspective.
- Up to six saved views, kept with the project.

### Export
| Kind | Formats |
|---|---|
| 2D drawings | SVG with named layers (Illustrator, Inkscape), vector PDF, PNG at 150 or 300 dpi, DXF in metres with contour heights |
| 3D models | Rhino `.3dm`, SketchUp `.skp` (2017 to 2026), OBJ + MTL, glTF `.glb`, STL with an optional solid base for 3D printing; ground smooth, stepped in terraces, or flat |
| Images | 2× and 4× PNG renders from the 3D view, through the chosen camera |
| Report | A 12-page A4 landscape site report in PDF (Montserrat, app colours): cover, key figures, figure-ground, walkshed, terrain, sun and shadows, sun hours, sky view, wind, noise, sections, sources; unrun studies show a "Not run" page |

Every drawing and report carries a scale bar, north arrow and the attribution its data needs.

### Workspace
- English, German and Arabic (right to left), dark and light themes, and a one-minute tour on first visit.
- A [user guide](./public/guide/index.html) with screenshots of every tool, under **Help → User guide**.
- Projects save in your browser and as `.opensite.json` files you can share. Project files hold your site and settings only, not the map data, which is fetched again when opened.

---

## Privacy and cost

- **No cookies, no analytics, no tracking.** Your projects stay in your browser's storage.
- **Clear my data** (Project settings, or the "What we store" page) removes everything GravityMap has saved.
- The privacy policy, "What we store" page and terms of use are in English, German and Arabic, and list every outside service the app contacts.
- **Zero cost** is a hard rule: every library is MIT, BSD, ISC, Apache-2.0 or similar (all compatible with the AGPL-3.0), and every data source is free to use without a key.

---

## Run it locally

You need [Node.js](https://nodejs.org) 22.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build the production site into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | Check types (TypeScript strict) |
| `npm run lint` | Run ESLint |
| `npm test` | Run the unit tests (Vitest) |
| `npm run test:e2e` | Run the browser tests (Playwright) |
| `npm run legal` | Rebuild the privacy and legal pages in `public/legal/` |
| `npm run check:overture` | Check for a newer Overture Maps release |

Pushes to `main` are built and published at <https://gravity-map.com> by Cloudflare (connected to this repository). CI runs the type check, lint, unit tests and build on every pull request.

### Hosting (Cloudflare)

The build is a plain static site with relative asset paths, so it runs from the root of any static host. On Cloudflare the settings are: build command `npm run build`, output directory `dist`, environment variable `NODE_VERSION=22`, plus `VITE_CORS_PROXY_URL` if the cadastre proxy is used. [`public/_headers`](./public/_headers) adds long-lived caching for the hashed files and `nosniff`; [`wrangler.jsonc`](./wrangler.jsonc) names the Worker `gravitymap`, serves `dist` as a single-page site and enables previews. Pull requests get their own preview address. The proxy only answers origins listed in its `ALLOWED_ORIGIN`, so a new site address must be added there before cadastre lookups work from it.

### Preview branch

Pull requests can target the `preview` branch instead of `main`. Cloudflare builds `preview` to its own stable address (behind Cloudflare Access), so several changes can be tried together. When they look right, open a pull request from `preview` into `main` and merge it with a merge commit (not a squash), so the two branches stay in step. CI runs on both branches.

### Cadastre proxy (optional)

Government cadastre services in Germany and Luxembourg do not allow browser requests from other sites. [`proxy/`](./proxy) is a small Cloudflare Worker, on the free plan, that forwards requests only to those hosts and only for the origins you list. Deploy it with `cd proxy && npx wrangler deploy`. Everything else works without it.

---

## Tech stack

- **App:** Vite, Preact with `@preact/signals`, TypeScript in strict mode
- **Map and 3D:** MapLibre GL JS 6, Terra Draw, Three.js
- **Geometry and analysis:** Web Workers through Comlink, Turf, proj4, polygon-clipping, d3-contour, SunCalc
- **Export:** rhino3dm (WASM), openskp, jsPDF with svg2pdf.js, fflate

Heavy work (tile decoding, stitching, shadows, terrain, exports) runs in Web Workers, so the map stays responsive. Large features such as the 3D view, the report and each analysis tool load only when first used.

---

## How it fits together

```
Draw a site
   │
   ▼
Adapters (in Web Workers): fetch, normalize to one schema, stitch tiles, clip to site + 100 m
   │
   ▼
Site model: WGS84 + local metric UTM coordinates
   │
   ├── Analysis: terrain, sun, shadow, wind, thermal comfort, noise, walkshed, metrics
   ├── 2D map: MapLibre layers styled by the active diagram style
   ├── 3D view: Three.js scene from the same model
   └── Export: SVG · PDF · PNG · DXF · 3DM · SKP · OBJ · GLB · STL · report
```

Every view and export reads from the same site model, so a drawing, a 3D model and the report always agree. See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

| Folder | Contents |
|---|---|
| `src/data/` | Data sources, adapters, tile decoding and loaders |
| `src/model/` | The normalized site model and height rules |
| `src/geo/` | Projections, areas, Jordan support |
| `src/analysis/` | Terrain, sun, wind, facade, sky view, thermal comfort (UTCI), noise, walkshed, metrics, design notes |
| `src/workers/` | Web Workers for data, terrain, analysis and export |
| `src/map/`, `src/three/` | The 2D map and the 3D view |
| `src/style/` | Diagram styles, palettes and hatches |
| `src/export/` | All 2D, 3D and report exporters |
| `src/ui/`, `src/i18n/` | Panels and dialogs, and the English, German and Arabic text |
| `proxy/` | The optional cadastre proxy |
| `tests/` | Unit tests (`unit/`) and browser tests (`e2e/`) |

---

## Adding a data source

A new source, such as a national cadastre or another open dataset, is added as an adapter:

1. **Check the endpoint first.** Confirm it is free, needs no key, allows browser requests (or add its host to the proxy), and record what you found in [`docs/ENDPOINTS.md`](./docs/ENDPOINTS.md).
2. **Write the adapter** in `src/data/adapters/`. It turns the provider's data into the shared types in `src/model/types.ts`; see `overture-buildings.ts` or `parcels.ts` for examples.
3. **Register the source** in `src/data/sources.ts` with its licence, attribution text and URL, so it is credited in the app and in every export. Add it to [`docs/LICENSES.md`](./docs/LICENSES.md).
4. **Allow its origin** in `src/data/csp-origins.ts`, or the production Content Security Policy will block it.
5. **List it in the privacy policy** in `scripts/legal-content.ts`, then run `npm run legal`.
6. **Add a unit test** with a small recorded fixture. Tests never touch the network.

`tests/unit/sources.test.ts`, `csp-origins.test.ts` and `privacy.test.ts` fail if step 3, 4 or 5 is missing.

---

## Data sources

All free and open. Each one is credited in the app and in every export it appears in.

| Data | Source | Licence |
|---|---|---|
| Basemap | [OpenFreeMap](https://openfreemap.org), OpenMapTiles, [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL 1.0 |
| Buildings, roads, land use, water | [Overture Maps Foundation](https://overturemaps.org) | ODbL 1.0 |
| Elevation | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Terrarium) | Open data (SRTM, EU-DEM, USGS 3DEP and others) |
| Wind, and the weather for thermal comfort | [Open-Meteo](https://open-meteo.com), ERA5 reanalysis (Copernicus) | CC BY 4.0 |
| Thermal comfort index | UTCI, Bröde et al. 2012 ([utci.org](https://utci.org)); polynomial as published, checked against the MIT-licensed pythermalcomfort | Published method |
| Place search | [Photon](https://photon.komoot.io) and [Nominatim](https://nominatim.openstreetmap.org) | ODbL 1.0 |
| Satellite | [Sentinel-2 Cloudless](https://s2maps.eu) by EOX | CC BY 4.0 (2016); later years CC BY-NC-SA 4.0 |
| Satellite | [Esri World Imagery](https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer) | Esri terms; non-commercial viewing |
| Parcels, orthophotos (Germany) | [Rhineland-Palatinate LVermGeo](https://lvermgeo.rlp.de) ALKIS and DOP20 | dl-de/by-2-0 |
| Parcels (Luxembourg) | [Luxembourg cadastre](https://data.public.lu) (PCN) | CC0 1.0 |

Some imagery is free for non-commercial use only. Read [`docs/LICENSES.md`](./docs/LICENSES.md) before any commercial use.

---

## Roadmap

Every release is listed in the [changelog](./CHANGELOG.md).

- **Done:** Phases 0 to 8 (map, data, terrain, sun and wind, styles, 3D, exports, report), Phase 9 (workspace redesign) and Phase 10 (analysis tools).
- **In progress, Phase 11 (compose and 3D):** camera presets, saved views, the Explode tab (v0.12.0), site sections (v0.14.0), terrain in 3D (v0.16.0), placing your own 3D model (v0.20.0) and demolishing or replacing a building (v0.21.0) are done.
- **In progress, Phase 12 (output):** laser-cut sheets with numbered parts, the Fabricate tab (v0.22.0), are done. Still to come: a 12-page site report, and places, facilities and infrastructure layers.

---

## Contributing

The house rules: no paid services, permissive licences only, strict TypeScript, heavy work in workers, small commits, and run `npm run typecheck`, `npm run lint` and `npm test` before each commit. Versions follow [Semantic Versioning](https://semver.org/), and each release adds an entry to [`CHANGELOG.md`](./CHANGELOG.md).

---

## Support

GravityMap is free and stays free. If it helps your work, the donation links are in the app's Donate menu, on the welcome screen and under Help → About. Donations are voluntary and unlock nothing. The links are set in `src/support/links.ts`.

## Licence

GravityMap is free software under the [GNU Affero General Public License v3.0](./LICENSE) (AGPL-3.0), © 2026 Mundooo. You can use, study, change and share it, including commercially, as long as your version stays open under the same licence. The AGPL also covers running it as a website: if you host a modified copy for other people, you must offer them its source.

The licence covers the code, not the brand. The name GravityMap, its logo and the gravity-map.com address are reserved; a fork needs its own name and logo. See [`NOTICE`](./NOTICE). Drawings, models and reports you make with GravityMap belong to you.

Versions up to 0.26.0 were released under the MIT License and stay available under it. Map data and other third-party content keep their own licences; see [`docs/LICENSES.md`](./docs/LICENSES.md).

By sending a contribution you license it under the AGPL-3.0 and allow the copyright holder to also license it under other terms.
