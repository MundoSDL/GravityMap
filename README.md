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

[Try it](https://gravity-map.com/) · [User guide](https://gravity-map.com/guide/) · [Changelog](./CHANGELOG.md) · [Developer guide](./docs/DEVELOPMENT.md) · [Data licences](./docs/LICENSES.md)

</div>

<br>

<p align="center">
  <img src="docs/images/hero-amman-shadows-3d.webp" alt="A 3D model of Jabal Amman, Jordan, on its real terrain, with long winter shadows cast by every building" width="100%">
  <br>
  <sub>Jabal Amman, Amman, as a 3D model on its real terrain, with the shadows of 21 December at 15:00.</sub>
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
5. **Take it with you.** Export SVG, PDF, DXF, Rhino, SketchUp, OBJ, glTF or STL files, or a 13-page site report.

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
  <img src="docs/images/site-report.webp" alt="Four pages of the 13-page site report: cover, terrain, sun hours and wind" width="100%">
  <br>
  <sub>The 13-page A4 site report, made in one click: cover, key figures, terrain, sun, shade, wind, rain and humidity, noise and sources.</sub>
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
| **Rain and humidity** | Rain, rainy days, humidity and temperature by month, averaged over the last ten years of ERA5 records, with a design note; works for any place |
| **Thermal comfort** | How comfortable the open ground feels on a hot, cold or typical day, as UTCI (the temperature it feels like), from sun, shade, sky view, ground, trees, wind and humidity; works for any place, the weather is looked up from the site's own location |
| **Traffic noise** | A first estimate of road noise on open ground from the class of each road |
| **Walkshed** | Streets you can reach on foot in 5, 10 and 15 minutes from the middle of the site |
| **Metrics** | Buildings on site, footprint, floor area, floor area ratio, heights, coverage and open ground |

Most results come with a **design note**: a sentence of plain advice, such as where the sheltered side is or which walls need shade. Each analysis tool loads only when you open it.

### Sketch notes
- Draw access arrows, dashed sightlines, freehand lines and zoning zones straight onto the 2D map, each with a colour and a label.
- Saved with the project, laid on the ground in the 3D view, drawn in the SVG, PDF, PNG and DXF exports, and on their own "Site notes" sheet in the site report (Arabic labels included).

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
| Report | A 13-page A4 landscape site report in PDF (Montserrat, app colours): cover, key figures, figure-ground, walkshed, terrain, sun and shadows, sun hours, sky view, wind, rain and humidity, noise, sections, sources; unrun studies show a "Not run" page; a "Site notes" sheet is added when you sketched something |

Every drawing and report carries a scale bar, north arrow and the attribution its data needs.

### Workspace
- English, German and Arabic (right to left), dark and light themes, and a one-minute tour on first visit.
- A [user guide](./public/guide/index.html) with screenshots of every tool, under **Help → User guide**.
- Projects save in your browser and as `.opensite.json` files you can share. Project files hold your site and settings only, not the map data, which is fetched again when opened.

---

## Privacy and cost

- **No cookies of its own, no analytics, no tracking.** Your projects stay in your browser's storage. The one outside service that may store a security cookie is the Cloudflare bot check in front of the German and Luxembourg parcel lookups; it loads only when such a lookup needs it.
- **Clear my data** (Project settings, or the "What we store" page) removes everything GravityMap has saved.
- The privacy policy, "What we store" page and terms of use are in English, German and Arabic, and list every outside service the app contacts.
- **Zero cost** is a hard rule: every library is MIT, BSD, ISC, Apache-2.0 or similar (all compatible with the AGPL-3.0), and every data source is free to use without a key.

---

## Run it yourself

GravityMap is open source. To try it on your own machine you need [Node.js](https://nodejs.org) 22:

```bash
git clone https://github.com/MundoSDL/GravityMap.git
cd GravityMap
npm install
npm run dev
```

Then open http://localhost:5173. The [developer guide](./docs/DEVELOPMENT.md) covers building, testing, hosting and contributing, and the [architecture notes](./docs/ARCHITECTURE.md) explain how the code fits together.

---

## Where the data comes from

Buildings, roads and land use come from [Overture Maps](https://overturemaps.org), the basemap from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors via OpenFreeMap, elevation from AWS Terrain Tiles, and weather from Open-Meteo (ERA5). All of it is free and needs no key. Every source and its licence is listed in [Data sources](./docs/DATA_SOURCES.md), and each one is credited in the app and in every export. Some satellite imagery is free for non-commercial use only; read [`docs/LICENSES.md`](./docs/LICENSES.md) before any commercial use.

---

## Support

GravityMap is free and stays free. If it helps your work, the donation links are in the app's Donate menu, on the welcome screen and under Help → About. Donations are voluntary and unlock nothing. The links are set in `src/support/links.ts`.

## Licence

GravityMap is free software under the [GNU Affero General Public License v3.0](./LICENSE) (AGPL-3.0), © 2026 Mundooo. You can use, study, change and share it, including commercially, as long as your version stays open under the same licence. The AGPL also covers running it as a website: if you host a modified copy for other people, you must offer them its source.

The licence covers the code, not the brand. The name GravityMap, its logo and the gravity-map.com address are reserved; a fork needs its own name and logo. See [`NOTICE`](./NOTICE). Drawings, models and reports you make with GravityMap belong to you.

Versions up to 0.26.0 were released under the MIT License and stay available under it. Map data and other third-party content keep their own licences; see [`docs/LICENSES.md`](./docs/LICENSES.md).

By sending a contribution you license it under the AGPL-3.0 and allow the copyright holder to also license it under other terms.
