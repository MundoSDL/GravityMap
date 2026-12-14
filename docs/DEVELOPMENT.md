# Developing GravityMap

This page is for people who want to run, change or host GravityMap. If you only want to use it, open [gravity-map.com](https://gravity-map.com/) and see the [README](../README.md).

More detail lives next to this page: [Architecture](./ARCHITECTURE.md), [Data endpoints](./ENDPOINTS.md), [Data and software licences](./LICENSES.md) and the [changelog](../CHANGELOG.md). Where the data comes from is listed in [Data sources](./DATA_SOURCES.md).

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

The build is a plain static site with relative asset paths, so it runs from the root of any static host. On Cloudflare the settings are: build command `npm run build`, output directory `dist`, environment variable `NODE_VERSION=22`, plus `VITE_CORS_PROXY_URL` and `VITE_TURNSTILE_SITE_KEY` if the cadastre proxy is used (see below). [`public/_headers`](../public/_headers) adds long-lived caching for the hashed files and `nosniff`; [`wrangler.jsonc`](../wrangler.jsonc) names the Worker `gravitymap`, serves `dist` and enables previews. A tiny Worker ([`worker/index.ts`](../worker/index.ts)) answers only `/`: it adds `Link` headers and returns `index.md` to clients that ask for `text/markdown`. Search files (`robots.txt`, `sitemap.xml`, `llms.txt`) live in `public/`; add any new public page to `sitemap.xml` (a test checks this). Pull requests get their own preview address. The proxy only answers origins listed in its `ALLOWED_ORIGIN`, so a new site address must be added there before cadastre lookups work from it.

### Preview branch

Pull requests can target the `preview` branch instead of `main`. Cloudflare builds `preview` to its own stable address (behind Cloudflare Access), so several changes can be tried together. When they look right, open a pull request from `preview` into `main` and merge it with a merge commit (not a squash), so the two branches stay in step. CI runs on both branches.

### Cadastre proxy (optional)

Government cadastre services in Germany and Luxembourg do not allow browser requests from other sites. [`proxy/`](../proxy) is a small Cloudflare Worker, on the free plan, that forwards requests only to those hosts and only for the origins you list. Deploy it with `cd proxy && npx wrangler deploy`. Everything else works without it.

#### Bot check (Cloudflare Turnstile)

A public proxy is a free relay to the government servers, so it can ask for a [Cloudflare Turnstile](https://www.cloudflare.com/application-services/products/turnstile/) check. With `TURNSTILE_REQUIRED = "true"` (the default in [`proxy/wrangler.toml`](../proxy/wrangler.toml)) every lookup needs a session token:

1. The browser solves a Turnstile challenge (invisible unless Cloudflare wants a click; action `cadastre`) and POSTs the token to the proxy's `/session`.
2. The proxy checks it with Siteverify (success, action and the page hostname from `TURNSTILE_HOSTNAMES`) and answers with a token signed by HMAC, valid for ten minutes. The Worker keeps no state and sets no cookies.
3. Each lookup sends `Authorization: Bearer <token>`. On a 401 the app solves a new challenge once.

Setup, in this order:

1. Create a Turnstile widget (managed mode) whose domains include the site, e.g. `gravity-map.com`. Add `localhost` for local tests.
2. Store its **secret key** on the proxy, from your own terminal (never commit it or paste it into a chat): `cd proxy && npx wrangler secret put TURNSTILE_SECRET`. Then `npx wrangler deploy`. Without the secret a proxy that has `TURNSTILE_REQUIRED = "true"` answers 503 to everything.
3. Build the site with `VITE_CORS_PROXY_URL` (the proxy's address) **and** `VITE_TURNSTILE_SITE_KEY` (the widget's public site key). The key is what adds `https://challenges.cloudflare.com` to the page's script, frame and connect sources, and it is loaded only when a lookup needs the check.

A build without `VITE_TURNSTILE_SITE_KEY` sends plain requests, so it needs a proxy deployed with `TURNSTILE_REQUIRED = "false"`. Turnstile may store a security cookie of its own; the privacy page says so (`npm run legal` rebuilds it from `src/privacy/recipients.ts` and `scripts/legal-content.ts`).

## Tech stack

- **App:** Vite, Preact with `@preact/signals`, TypeScript in strict mode
- **Map and 3D:** MapLibre GL JS 6, Terra Draw, Three.js
- **Geometry and analysis:** Web Workers through Comlink, Turf, proj4, polygon-clipping, d3-contour, SunCalc
- **Export:** rhino3dm (WASM), openskp, jsPDF with svg2pdf.js, fflate

Heavy work (tile decoding, stitching, shadows, terrain, exports) runs in Web Workers, so the map stays responsive. Large features such as the 3D view, the report and each analysis tool load only when first used.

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

Every view and export reads from the same site model, so a drawing, a 3D model and the report always agree. See [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md).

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

## Adding a data source

A new source, such as a national cadastre or another open dataset, is added as an adapter:

1. **Check the endpoint first.** Confirm it is free, needs no key, allows browser requests (or add its host to the proxy), and record what you found in [`docs/ENDPOINTS.md`](./ENDPOINTS.md).
2. **Write the adapter** in `src/data/adapters/`. It turns the provider's data into the shared types in `src/model/types.ts`; see `overture-buildings.ts` or `parcels.ts` for examples.
3. **Register the source** in `src/data/sources.ts` with its licence, attribution text and URL, so it is credited in the app and in every export. Add it to [`docs/LICENSES.md`](./LICENSES.md).
4. **Allow its origin** in `src/data/csp-origins.ts`, or the production Content Security Policy will block it.
5. **List it in the privacy policy** in `scripts/legal-content.ts`, then run `npm run legal`.
6. **Add a unit test** with a small recorded fixture. Tests never touch the network.

`tests/unit/sources.test.ts`, `csp-origins.test.ts` and `privacy.test.ts` fail if step 3, 4 or 5 is missing.

## Contributing

The house rules: no paid services, permissive licences only, strict TypeScript, heavy work in workers, small commits, and run `npm run typecheck`, `npm run lint` and `npm test` before each commit. Versions follow [Semantic Versioning](https://semver.org/), and each release adds an entry to [`CHANGELOG.md`](../CHANGELOG.md).
