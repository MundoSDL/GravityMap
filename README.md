# GravityMap

**GravityMap** is a free, open-source, browser-based **architectural site analysis and 2D/3D CAD export tool** built for architecture and urban design students, researchers, and practitioners.

Draw any site boundary anywhere in the world—with first-class regional support for **Europe** and **Jordan**—to generate environmental analysis diagrams, interactive 3D massing models, and scale-accurate CAD/BIM files directly in the browser with **zero API keys and zero running cost**.

---

## Key Features

- **Site Context Extraction (+100 m Buffer):** Streams and stitches 3D building footprints, road/rail hierarchies, waterways, green spaces, land-use zones, and **cadastral property parcels** (RLP ALKIS, Luxembourg Cadastre, and **Jordan DLS `EPSG:28193` `.geojson`/`.dxf` parcel import**) into a local metric coordinate system (`UTM` + **Jordan Transverse Mercator `EPSG:28193`**).
- **High-Resolution Aerial & Satellite Imagery:** Sub-meter **Maxar / Esri World Imagery (`0.3 m – 0.5 m / px`, Zoom 19)**, **Germany RLP DOP20 (`20 cm`)** orthophotos, and **EOX Sentinel-2 Cloudless (`10 m`, CC BY 4.0)** rendered cleanly underneath site analysis layers.
- **Topography, Contours & Slope Analysis:** Decodes global DEM tiles into metric elevation grids, generates marching-squares contour lines (`0.5 m` – `10 m` intervals), and computes Horn's 4-class slope distribution (`0–5°`, `5–15°`, `15–30°`, `>30°`).
- **Solar, Shadow & Wind Studies:**
  - Real-time building cast-shadow extrusion for any date and time of day, synced with dynamic **Kelvin solar color temperature** (`2800K` golden hour to `6500K` midday daylight).
  - **2 m Sun-Hours Heatmap** and interactive **Stereographic Polar Sun-Path Diagram**.
  - **16-Sector ERA5 Wind Rose** (annual & seasonal `DJF` / `MAM` / `JJA` / `SON`) powered by Open-Meteo historical reanalysis.
- **Architectural Diagram Styling:** 6 built-in architectural presets (*Mono Line*, *Figure-Ground*, *Soft Context*, *Night*, *Heights*, *Use*), **24 curated 5-color palettes**, vector SVG hatches, and true paper-millimeter line weights.
- **Interactive 3D Viewport:** Three.js 3D massing model with buildings anchored to sloped terrain, real-time directional sun shadows, and procedural facade modes (**Jordanian White Limestone `Hajar`**, **Modern Curtain Wall**, **Clay Massing**, and **CAD Wireframe**).
- **2D, 3D & 7-Page Site Report Exports:**
  - **2D Sheets & CAD:** Layered Vector `SVG` (Illustrator / Inkscape), Vector `PDF`, High-DPI `PNG` (`150` / `300 DPI`), and AutoCAD `DXF` (`$INSUNITS = Meters` with 3D Z-elevations on contours).
  - **3D Models & Printing:** McNeel Rhino `3DM`, Trimble SketchUp `SKP` (2017–2026), Wavefront `OBJ + MTL` (`.zip`), binary `GLB` (glTF 2.0), and watertight manifold `STL` with solid plinth base-plates for 3D printing.
  - **7-Page Architectural Site Report (`PDF`):** A4 landscape multi-page report with vector cover overview, GFA/FAR urban figures, figure-ground & land-use breakdown, contour/slope sheet, solstice/equinox shadow small multiples, seasonal wind roses, and full open-data license registry.
- **Multilingual UI & Portable `.opensite.json` Projects:** Instant UI switching between **English (`EN`)**, **German (`DE`)**, and **Arabic (`عربي`)**, plus lightweight `.opensite.json` project save/load.

---

## Tech Stack

- **Frontend:** Vite 8 · Preact · `@preact/signals` · TypeScript (strict)
- **2D & 3D Engines:** MapLibre GL JS v5 · Terra Draw · Three.js · `earcut`
- **Spatial & Environmental Compute:** Web Workers (`Comlink`) · `@turf/*` · `proj4` · `polygon-clipping` · `d3-contour` · `suncalc`
- **CAD & 3D Serializers:** `rhino3dm` (WASM) · `openskp` · `jspdf` + `svg2pdf.js` · `fflate`

---

## Getting Started

```bash
# Install dependencies
npm install

# Start the local development server (http://localhost:5173)
npm run dev

# Run typecheck, linter, and unit tests
npm run typecheck
npm run lint
npm test

# Build for production
npm run build
```

---

## Data Sources & Attribution

GravityMap runs entirely on open data without requiring paid API keys:
- **Basemap & Vectors:** © [OpenFreeMap](https://openfreemap.org) · © [OpenMapTiles](https://openmaptiles.org) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [Overture Maps Foundation](https://overturemaps.org)
- **Elevation (DEM):** AWS Open Data Terrain Tiles (Mapzen Terrarium)
- **Climate & Wind:** [Open-Meteo](https://open-meteo.com) ERA5 Reanalysis (Copernicus Climate Change Service — CC BY 4.0)
- **Satellite Imagery:** Sentinel-2 Cloudless by [EOX IT Services GmbH](https://s2maps.eu) (CC BY 4.0)

See [`docs/LICENSES.md`](./docs/LICENSES.md) and [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for full attribution and technical documentation.

---

## License

GravityMap is licensed under the [MIT License](./LICENSE). Map data and other third-party content keep their own licences; see [`docs/LICENSES.md`](./docs/LICENSES.md).
