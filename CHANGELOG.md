# Changelog

## v1.2.5 — The app matches the new logo

- **Wordmark font.** The name "GravityMap" in the top bar and on the welcome screen is now set in Manrope SemiBold, the typeface of the new wordmark. The name beside the rings on the User guide and legal pages uses it too. Only the name changes; the rest keeps Montserrat. The font file is self-hosted (about 14 KB, no font CDN).
- **New rings.** The logo rings are redrawn as in the brand kit: slightly thicker rings, a tighter gap between them and a slightly larger dot. They replace the old rings in the top bar, the welcome screen, the browser tab icon, the iPhone home-screen icon, the User guide and legal pages, and the logo in the README.
- **Closer to the name.** The gap between the rings and the name is now 0.2 of the rings' width, as in the kit.
- **Report.** The site report's logo is drawn with the same open rings (it used filled discs), on the cover and in every sheet header, and the name in the sheet header is set in Manrope SemiBold (embedded, about 46 KB more in the code). The rest of the report text stays in Montserrat.

## v1.2.4 — Fix "bad response code 404" when loading site context

- Loading a site failed with "bad response code 404" because the Overture Maps release names built into the app had been removed from the public bucket. The app now asks the bucket which releases exist and uses the newest, falling back to older ones if a file is missing.

## v1.2.3 — What's new for Rain and humidity

- **What's new tab.** The welcome screen's What's new tab now tells about **Rain and humidity** (picture, three lines, English, German and Arabic) instead of the 1.0 Sketch notes text. "Try it" closes the screen, opens the Analysis tab and opens the Rain and humidity section. Returning visitors who hid the welcome screen see it once more, on What's new, and the Help menu shows the orange dot and the "New" tag until they have read it.

## v1.2.2 — Small fixes to Rain and humidity

- **Report sheet when the weather service fails.** If Open-Meteo is busy or times out while the report is made, the Rain and humidity sheet now says the record could not be loaded and to try again in a little while. It used to print the service's raw error (for example "Open-Meteo HTTP 429").
- **No false zeros.** When the record has no humidity or no temperatures for a month, that month is left empty (a gap in the humidity line, no temperature bar, "not available" in the key figures) instead of showing 0 % or 0 °C, and the yearly averages use only the months that have a figure. Humidity and temperature now follow the same rule as rain: a month of one year counts only when at least 80 % of its days have a value.
- **Tidy axis labels.** Very dry places no longer get labels such as 0.30000000000000004 on the rain axis, in the panel or the report.
- **Report captions.** The captions under the rain and temperature charts sit inside their panels, clear of the month letters and the panel's edge.
- **One request, not two.** Opening Rain and humidity and making the report straight away now share one ten-year request to Open-Meteo, and closing the panel early no longer throws the answer away.
- **Flat temperature record.** A record where every month is 0 °C can no longer break the temperature chart scale (the axis is at least ten degrees tall).

## v1.2.1 — User guide and privacy pages brought up to date

- **User guide (English and Arabic).** New sections for what had no text yet: **Undo and Redo** (buttons, keys, what is and is not covered), **Rain and humidity**, **Thermal comfort**, **Traffic volume and zoning**, **Roof colours**, **Laser-cut model sheets (Fabricate tab)**, **Surface temperature** (in the satellite section) and **terrain relief** on the map, plus **stepped terraces** in the 3D export. The Help menu line now says what the orange dot and "New" tag on What's new mean, and the **Donate** menu is described. Keyboard shortcut table gains Undo and Redo. The project file line lists sketch notes and placed 3D models. The data table gains rain, humidity and surface temperature. The guide's licence lines said MIT; they now say AGPL-3.0. The note about the pictures says which newer tools are described in words only (no screenshots were retaken).
- **Privacy policy, "What we store" and terms (English, German, Arabic).** The Cloudflare Turnstile bot check is described as optional: it applies only where a site has switched it on, otherwise challenges.cloudflare.com is never contacted. The "no cookies" line says the same. Hosting is named "Cloudflare" (the site runs on Workers, not Pages). The weather service entry now also covers the ten-year rain and humidity record. Stored data now names sketch notes and placed 3D models, says the undo history is kept in memory only, and lists two keys that were stored but missing from the page: `gm.roofColors` and `gm.mapTerrain` ("Clear my data" already removed them, because it removes every `gm.` key).
- **Test fix.** The check that every storage key is listed only matched lower-case names, which is how the two keys above slipped through. It now matches camel-case names too.
- Last updated date on the legal pages: 14 December 2026.
- **A Ko-fi button in Help → About.** The "Support me on Ko-fi" link there is now a black button with a small coffee cup, in English, German and Arabic. It is an ordinary link to the Ko-fi page: Ko-fi's own button script is not used, because it would have to run on every visit, ask the browser to allow a script from Ko-fi, and write into the page while it loads. Nothing is loaded from Ko-fi until someone clicks.

## v1.2.0 — Rain and humidity

- **A new "Rain and humidity" section in the Analysis tab.** For the loaded site it shows the climate of the place by month, averaged over the last ten full years of Open-Meteo's ERA5 record, so one wet or dry year does not set the picture: rain in a year, rainy days (1 mm or more), mean humidity and temperature, the wettest and driest month, and three small charts. **Rain by month** has a bar for the average, a thin line from the driest to the wettest year of the ten, and the average number of rainy days above each bar. **Humidity by month** is a line on a 0 to 100 % scale. **Temperature by month** shows the average night low to the average afternoon high with the mean marked. Hovering a bar or dot gives its numbers; every chart has a text label for screen readers.
- **A design note** under the charts, picked from the place's own numbers: a dry climate (under 250 mm a year: catch roof water, plant for little water), a seasonal one (60 % or more of the rain in three months: size drainage for those months, name them), a humid one (mean humidity 75 % or more: air movement, quick-drying materials) or an even one.
- **Works anywhere.** The month names, seasons and wet months come from the place's own data and local calendar days (`timezone=auto`); nothing is set for a city or a country. Checked against the live service for Amman and Trier. Months run left to right in every language. English, German and Arabic.
- **In the site report.** A new sheet "Rain and humidity", after Wind, draws the same three charts with the key figures and the design note. The report now has **13 sheets** (14 with Site notes); a report made offline shows the sheet as "Not run" with a hint. The guide, README and site descriptions say 13.
- **Self-contained.** The panel is one lazy-loaded file (`src/ui/analysis/ClimatePanel.tsx`) that reads only the site's location and loads its own data; the maths are in `src/analysis/climate-normals.ts`. It can be moved to another tab with a one-line change in `StudyTabs.tsx`.
- **Privacy.** The ten-year daily record (about 90 kB) is requested from the same Open-Meteo host the wind rose and thermal comfort already use, and kept in the browser for a year under `gravitymap:climate-normals-v1:`; the storage page (English, German, Arabic) lists it. `docs/ENDPOINTS.md` section 2.2g has the request.
- **Limits.** ERA5 is a grid about 25 km wide, so rain at the site can differ from it, and the figures are ten-year averages, not design rainfall. Nothing from a forecast or the last few weeks is shown yet, and rain and humidity are not on the map.

## v1.1.0 — Undo and Redo for everything you draw

- **One Undo / Redo for the whole app.** Two buttons in the top bar (next to Save) and the keys **Ctrl/Cmd + Z** (undo) and **Ctrl/Cmd + Shift + Z** or **Ctrl + Y** (redo). A short message says what was undone ("Undone: sketch notes"), and the button tooltip names what the next click will undo. Up to 100 steps are kept for as long as the page is open.
- **What it covers.** The site outline (drawing it, dragging a corner, moving it, clearing it with Delete), sketch notes (adding, dragging a corner, labels, colour, turning an arrow round, deleting, clear all), section lines, building changes (demolish, replace, new buildings, height overrides), saved 3D views, and placed 3D models (adding, moving, scaling, removing). Changes that belong together are one step: replacing a building, or clearing the outline together with its section lines. A drag is one step, not one per mouse move, and a new mouse press always starts a new step.
- **While drawing a sketch,** Ctrl/Cmd + Z first takes the last corner back (as Backspace does); only when nothing is being drawn does it undo a finished step.
- **Typing is left alone.** In a text box, Ctrl/Cmd + Z still undoes the typing. With a dialog open the keys do nothing.
- **Not covered, on purpose:** what is only a view or a setting (camera, layer visibility, basemap, style, date and time, analysis choices, what is selected), and the layer list order and names. Opening a project file or loading a saved project starts a fresh history, and clearing the loaded site drops its building changes from the history. A model removed long ago can no longer be brought back once more than 120 MB of removed model files are held.
- **Fix:** when the site outline was changed from outside the drawing tools (Undo, Redo, or opening a project file), the drawing tool kept showing the old shape; it now follows.
- Keyboard shortcut list in Help gains both shortcuts. English, German and Arabic (the arrows turn round in right-to-left).

## v1.0.1 — A security contact for researchers

- **`security.txt`.** `gravity-map.com/.well-known/security.txt` (RFC 9116) tells security researchers how to report a vulnerability: privately, through GitHub's "Report a vulnerability" form for this repository. It lists English, Arabic and German as preferred languages and an expiry date (renew it each year). It contains no email address. Served as plain text; unknown paths still answer 404.

## v1.0.0 — GravityMap 1.0: Sketch notes

GravityMap reaches 1.0, with Sketch notes as the release feature.

- **Sketch notes.** A new "Sketch notes" section in the left panel (under Site) lets you draw straight on the 2D map: **access arrows** (solid), **sightlines** (dashed arrows), **freehand** lines and **zones** (filled outlines for zoning boundaries and areas). Click to place points; double-click, Enter or Finish ends a path, Backspace takes a point back, Esc cancels. Freehand is a held-down stroke, thinned to a few points. Pick a sketch on the map or in the list to give it a label, change its colour (seven colours), turn an arrow round, drag its corner handles, or delete it (button or Delete key). Sketches work in any city, are limited to 150, and can be hidden with "Show on the map".
- **Saved with the project.** Sketches are kept in the browser with the rest of the project and written to the project file (`sketches`, optional, so older files open as before).
- **In the 3D view.** Sketches lie on the terrain in their colours: ribbons for arrows, dashed ribbons for sightlines, a translucent fill and outline for zones. They follow the ground, are clipped with the rest in the Section tab's isometric cut, and are hidden while the Explode tab shows its plates. (Labels are shown on the 2D map and in the report, not in 3D.)
- **In the 2D exports.** SVG, DXF, PDF and PNG carry the sketches as their own layers (zones, access arrows, sightlines, freehand lines, labels), in the colours they have on the map.
- **In the site report.** A "Site notes" sheet (before the sources) shows the sketches over the site plan, numbered, with a list of what each one is and its length or area. The sheet is left out when nothing was sketched, so reports without sketches are unchanged. Labels in Arabic (or any other script the report font lacks) are drawn by the browser into small pictures and placed on the sheet, so they read correctly; where a browser cannot draw them, the sketch's type name is shown instead.
- **User guide.** A "Sketch notes" section in the English and Arabic guide, with a picture of each.
- **What's new tab.** The welcome screen has two tabs, Welcome and What's new, and this release's entry announces GravityMap 1.0 (English, German, Arabic). Every returning visitor sees it once: visitors who hid the welcome screen get it once on What's new, visitors who did not tick "Don't show again" open on What's new instead of Welcome, and a first-time visitor who closes the screen without opening What's new gets it on the next visit. Until it has been read, Help carries a small orange dot and Help → What's new a "New" tag. It is also under Help → What's new. Each release is one block in `index.html` (version, title, text, three bullets, a picture) with German and Arabic text beside it. "Try it" closes the screen and takes you to Sketch notes. `gm.welcome` now also remembers which release's news was seen (the storage page says so).
- **Version.** The version is 1.0.0 everywhere it shows: the header badge, the new line in Help → About, the welcome screen and the What's new tab.

## Also in v1.0.0 — Bot check for the cadastre proxy (Cloudflare Turnstile)

- **The proxy asks for a Turnstile check.** The cadastre proxy Worker forwards requests to the German and Luxembourg government servers for anyone whose browser says it comes from gravity-map.com, which any script can fake. Now a visitor first passes a Cloudflare Turnstile check (invisible unless Cloudflare wants a click), the proxy verifies it with Siteverify (valid, action `cadastre`, page hostname gravity-map.com) and hands back a session token signed by HMAC, good for ten minutes. Every lookup carries it; without one the proxy answers 401. The Worker keeps no state and sets no cookies. Without its `TURNSTILE_SECRET` a proxy that requires the check answers 503 (it never fails open).
- **Loaded only when needed.** The Turnstile script is fetched from `challenges.cloudflare.com` only when a parcel lookup in Germany or Luxembourg has to go through the proxy and nothing is cached, never when the app opens, and never for Amman or other places. The page policy allows that one origin (script, frame and connect) only in a build that has `VITE_TURNSTILE_SITE_KEY`.
- **If the check cannot finish** (blocked by an extension, no network) the parcel panel says so in plain words (English, German, Arabic) instead of "unreachable".
- **Privacy pages (English, German, Arabic).** Name Cloudflare Turnstile as a recipient, say what it receives and why, and replace "no cookies" with "no cookies of its own": Turnstile may store a security cookie of its own. The README says the same.
- **To switch it on** (nothing changes on the live site until then): set the secret with `cd proxy && npx wrangler secret put TURNSTILE_SECRET`, deploy the proxy, and build the site with `VITE_CORS_PROXY_URL` and `VITE_TURNSTILE_SITE_KEY`. Steps are in `docs/DEVELOPMENT.md`.

## v0.28.0 — Easier to find in Google and AI search

- **Crawler files.** `robots.txt` welcomes search engines and AI answer crawlers (Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot, Claude-User) and refuses AI *training* crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot and similar), with a Content Signal line (`search=yes, ai-input=yes, ai-train=no`) and the sitemap address. `sitemap.xml` lists the app, the user guide (English and Arabic) and the legal pages. `llms.txt` is a short plain-text description of GravityMap for AI tools.
- **Home page tags.** A clearer title and description, a canonical address, link previews for chat apps and social networks (a 1200 × 630 picture of 3D Amman with its shadows), schema.org `WebApplication` data, and a favicon. The page policy is unchanged: the structured data is a data block, not a script. People without JavaScript, and crawlers that do not run it, now see a plain-text description with links to the guide.
- **User guide.** Canonical and language links tie the English and Arabic guide pages together.
- **Plain-text home page for AI tools.** A tiny Worker answers only `/`: a request that asks for `text/markdown` gets `index.md`, everything else gets the normal page, and both carry `Link` headers pointing at `llms.txt`, the guide and the Markdown copy. Every other file is still served straight from the static assets.

## v0.27.3 — "GravityMap couldn't load" no longer appears by mistake

- **Welcome screen.** The "couldn't load, reload the page" message appeared when *any* script on the page failed, including scripts that are not part of GravityMap (a browser extension, a tag the page policy blocks). Reloading could not clear it. Now only GravityMap's own files count, the message never replaces a running app, and Reload fetches the failed files afresh first so a bad copy in the browser cache is replaced.
- **Hosting.** A missing file under `/assets` used to answer with the start page, marked as cacheable for a year. A missing file now answers 404 (`not_found_handling` is `none`); the app has no page paths of its own.

## v0.27.2 — The map opens on central Amman

- **New start view.** On a first visit (no saved project yet) the map now opens on central Amman, between Jabal Amman and Al-Balad at zoom 15.4, instead of Trier. Projects you saved keep their own view, and search or "my location" work as before.

## v0.27.1 — Ko-fi link and a Donate menu

- The Ko-fi page (<https://ko-fi.com/mundooo>) is now set in `src/support/links.ts`, so "Support on Ko-fi" shows next to "Sponsor on GitHub" in Help → About.
- **A Donate menu next to Help** in the top bar lists the Ko-fi and GitHub Sponsors pages. It replaces the "Support GravityMap" entry that was inside Help.
- **The welcome screen** gains one quiet line, "If you like it, a donation helps keep it alive.", with a Donate link to Ko-fi. It is plain text and a link, with no popup and no extra request.
- The privacy page names where the donation links are. English, German and Arabic throughout.

## v0.27.0 — AGPL-3.0 licence and brand notice

- **New licence: GNU AGPL-3.0** (`LICENSE`, `package.json`), replacing MIT from this version on. GravityMap stays free and open source. If someone runs a modified copy as a website, they must offer its source to their users. Versions up to 0.26.0 stay available under the MIT License.
- **`NOTICE` file** reserves the GravityMap name, logo and the gravity-map.com address (AGPL-3.0 section 7), asks forks to keep the copyright and attribution notices, and sets the contribution terms. Files you make with GravityMap belong to you.
- **Help → About** says "free and open source under the GNU AGPL-3.0" and gains "Source code" and "Licence" links (the AGPL asks for an easy way to reach the source). Translated into German and Arabic.
- **Terms of use** (English, German, Arabic) name the new licence and the reserved brand. README licence section and `docs/LICENSES.md` updated.
- Every runtime library is MIT, BSD, ISC, Apache-2.0, CC0 or similar, so all stay compatible with the AGPL-3.0. Map data licences are unchanged.

## v0.26.1 — Security hardening before the code is public

- **Cadastre proxy follows redirects only to allowed hosts.** Before, an upstream answer that redirected elsewhere was followed without checking the new address. Now each hop (at most three) must be an HTTPS address on the same allow-list, with no credentials and no odd port; anything else answers 502. Tests cover it. It takes effect when the proxy is deployed again.
- **Dependencies:** the lockfile moves to patched versions of `dompurify` (via jsPDF), `cross-spawn` and `minimatch`. `npm audit --omit=dev` now reports no known vulnerabilities; the 13 moderate findings left are in build and lint tools only and do not ship with the site.
- **Response headers:** `public/_headers` adds `X-Frame-Options: SAMEORIGIN` (no embedding by other sites) and a `Permissions-Policy` that turns off camera, microphone, location, payment and USB.
- **CI** runs with a read-only `GITHUB_TOKEN`.
- Comments, docs and the changelog no longer point at planning notes that are not part of the repository.

## v0.26.0 — Support GravityMap

- **A way to support the project.** Help → About now has a short note that GravityMap is free, with no ads and no account, and links to donation pages. Help → Support GravityMap opens it. Donations are voluntary and unlock nothing.
- **Plain links only.** The links open the donation site in a new tab (`noopener noreferrer`). Nothing is embedded or loaded from those sites, so the Content-Security-Policy does not change and your browser contacts them only if you click. A link with no address set is hidden; the Ko-fi page is added when it exists.
- **Terms and privacy pages** (English, German, Arabic) gain a "Voluntary support" section and one line saying the donation links are plain links.
- The note and the menu entry are translated into German and Arabic.

## v0.25.1 — Hosted at gravity-map.com on Cloudflare Pages

- **New address:** the site runs at <https://gravity-map.com>, built from `main` by Cloudflare. The GitHub Pages deploy workflow is removed and the README links point to the new address.
- **Privacy page names the real host.** The English, German and Arabic privacy pages now list Cloudflare Pages (Cloudflare, Inc., USA) as the host that sees your address when the site opens, instead of GitHub Pages.
- **Faster repeat visits:** a new `public/_headers` file lets Cloudflare cache the hashed script, style and font files for a year and sends `X-Content-Type-Options: nosniff`. The Content-Security-Policy stays in the page itself, so every host enforces the same policy.
- **Pull-request previews:** a new `wrangler.jsonc` tells Cloudflare to serve `dist` as a single-page site and lets its build make a preview for every pull-request branch. The live site is served as before.
- **A `preview` branch for trying changes together:** CI now also runs on pushes to, and pull requests into, a branch named `preview`. Cloudflare builds that branch to a stable preview address, so several pull requests can be merged into `preview` and tried together before `preview` is merged into `main`.
- The cadastre proxy's `ALLOWED_ORIGIN` now lists `https://gravity-map.com` (the old GitHub Pages address is dropped); it takes effect when the proxy is deployed again.

## v0.25.0 — A 12-page site report in the look of the app

(v0.24.0 is the traffic volume and zoning release.)

- **The site report grows from 7 to 12 A4 landscape pages** and is drawn in the app's own style: Montserrat, the grey Gamut panels, the clay and apricot marks, and the same map and analysis colours as on screen. Pages: cover and contents, key figures and findings, figure-ground and land use, walkshed and places, terrain, sun path and shadows, sun hours and facade rose, sky view and shade, wind, street noise, sections, sources.
- **New pages:** walkshed with the places counted along the walk, facade rose, sky view and shade by hour, street noise (a quick estimate) and the sections you drew. Sun hours, shade and the facade rose use the date chosen in the Analysis tab.
- **A study you did not run still gets its sheet**, marked "Not run" with a hint on how to run it, so the report always has the same 12 sheets. The code also supports leaving such pages out.
- **"Findings at a glance" is neutral:** numbers only, no advice. The detail pages keep short design notes.
- **Wind is still one year** (2025) of ERA5 hourly data, said on the page. The report is in English; it uses Montserrat's Latin glyphs, so Arabic text would need another font.
- **Pluggable pages.** Each page is a small module registered with `registerReportPage`, with its own order, sources and "not run" check; studies hand their results to the report with `publishReportResult`. Sheet codes, the page total, the contents and the sources page follow from the list. Future studies add a page with one file. See `docs/ARCHITECTURE.md`.
- The Walkshed panel now keeps its result for the report. Montserrat (OFL) is embedded in the PDF, about 75 KB, loaded only when a report is made.

## v0.24.0 — Traffic volume and zoning layers, for any city

(v0.23.0 is the thermal comfort release.)

- **Traffic volume** (new layer, off by default): every driveable road in and around the site coloured and sized by how many vehicles use it a day: 30,000 or more, 10,000 to 30,000, 3,000 to 10,000, 1,000 to 3,000, under 1,000. Footways, cycleways, paths, rail and tram are left out.
- **Zoning** (new layer, off by default): the site's surroundings sorted into nine zones (residential, mixed use, commercial, industrial, civic / education / health, green and open space, agricultural, transport, other).
- **Works in every city from the first day, and says what the data is.** Where nothing official is registered, traffic is a *typical volume for the road class* (not a count) and zoning is the *land use mapped in OpenStreetMap and Overture* (how land is used, not what the law allows). The legend under each row says which one you are looking at. GravityMap never presents an estimate as a count or a mapped use as legal zoning.
- **Amman and Trier** use these estimates today. Both cities' official sources were researched (details in `docs/ENDPOINTS.md` §2.2f): Trier's data is licensed dl-de/by-2.0 but its map services are not public OGC addresses; no Amman or Trier traffic-count service was found; the build environment could not reach the Amman municipality's host. No official feed is registered for either yet.
- **One adapter per place, not per feature.** `src/data/regional/` holds a registry of official feeds, each with the box it covers. A feed is an ArcGIS REST layer or a WFS plus a function that maps its own codes to GravityMap's zones or its own counts to vehicles a day, so adding a city (in any country) is one registry entry plus a licence and CORS check; the layers, legend, exports and tests do not change. A site is served by every feed whose box it meets; a feed that fails is named in the legend and the layer falls back to the estimate. Official zoning replaces the mapped land use where it covers the site; an official count sets the band of the road it sits on (within 35 m) and is drawn as a ringed dot.
- Both layers are rows in the layer list (drag, rename, show and hide), are included in the SVG and DXF exports (traffic by band colour, zoning by zone colour), and read English, German and Arabic. Nothing is downloaded when they are off, and no new outside service is contacted by this release.
- 27 new unit tests cover the volume bands and their edges, snapping a count to a road, the zone sorting, the ArcGIS and WFS request URLs (including the WFS latitude-first box), mapping and rejecting feed answers, a failing feed, adding a made-up city as one registry entry, and the layers working from road classes and mapped land use around real Amman and Trier coordinates.

## v0.23.0 — Thermal comfort: how the open ground feels, hot day or cold

(v0.20.0 to v0.22.0 are placed 3D models, demolishing or replacing a building, and the Fabricate tab.)

- **A new analysis tool, Thermal comfort,** and a **Thermal comfort** row in the layer list. It shows how comfortable the open ground of the site is for a person standing outside, as the **UTCI** (Universal Thermal Climate Index, Bröde et al. 2012): the temperature the weather feels like once sun, shade, wind and humidity are counted. The map is coloured by the ten official stress classes, from blue (cold stress) through pale green (no thermal stress, 9 to 26 °C) to deep red (extreme heat stress).
- **It works for any place on Earth.** The weather is looked up from the site's own location (Open-Meteo, ERA5, the last full year, no key) and nothing is written per city. The tool picks the day itself:
  - **Hot day:** in the place's hottest month, a recorded day hotter than 9 in 10 days of that month, shown at its warmest hour.
  - **Cold day:** the same for the coldest month, shown at midday.
  - **Typical day:** the middle value of each hour of a month you choose.
  - You can change the clock hour. Amman and Trier were the places it was built and checked for: in Amman a hot August afternoon reads about 45 °C in the sun and 38 °C in shade, in Trier about 38 °C and 32 °C.
- **What differs from cell to cell:** shade from the loaded buildings at the sun's real position for that date and hour, how much sky is visible, the ground (paving, grass, water, tree cover from the base map), and calmer wind in enclosed streets. The sun's heat on a standing person is worked out as a simplified radiation balance (short-wave from sun, sky and reflections; long-wave from sky, ground and walls).
- **The panel** gives the day used and its weather, the mean and range of UTCI, the share of open ground in the sun, how much cooler (or warmer) the sun makes it than shade, the share of ground in each stress class, a bar chart of the mean UTCI hour by hour through the day, and a design note ("shade is worth about 6 °C here: put trees or canopies where people sit", or "the sun is worth 7 °C: put seating where it reaches").
- **The layer is in exports:** with the layer on, the 2D exports carry it (SVG, DXF layer `THERMAL_COMFORT`, PDF) like the noise and sky view layers.
- **Limits, said plainly:** flat ground; walls are not traced one by one; trees count only where the base map marks forest or woods (single street trees are not in the data); wind in the street is a rule of thumb from sky view, not a wind simulation; the ground does not remember earlier heat. Use it to compare places and designs on the site, not as a measurement.
- The UTCI polynomial has 210 terms, taken from the open pythermalcomfort package (MIT) and checked against it to 1e-11; twelve reference values are in the tests. Credited in `docs/LICENSES.md`. New cache `gravitymap:climate-v1:` (the weather, kept a year or until Clear my data) is on the "What we store" page; no new host is contacted. English, German and Arabic.

## v0.22.0 — Fabricate: laser-cut model sheets

(v0.19.0 to v0.21.0 are the roof colours, placed 3D models and building edits releases.)

- **The Fabricate tab is built.** It turns the loaded site into a physical model for a laser cutter: a **base plate**, one **plate for every level of the ground** stacked like a card model, and the **buildings cut in layers**. Every part is **numbered** and nested onto sheets of your material.
- **Settings:** scale (1:500, 1:1000, 1:2000, 1:5000), the area (site only, or site and context), the sheet size (A4, A3, 600 × 400 mm, 900 × 600 mm), the thickness of the ground plates and of the building layers (1.5 to 6 mm), and a ground exaggeration (× 1 to × 3). The panel shows the model size and how much height one plate stands for before you make anything.
- **The sheets open in a popout over the workspace**, like the export screen: the chosen sheet large on the left, the sheet list, the line styles and the downloads beside it. Step through the sheets with the arrow keys or the list; Esc, a click outside or the close button closes it. **Show the sheets** in the panel opens it again.
- **Cut, score and engrave differ in colour and in line style:** cut is red and solid, score is blue and dashed, engrave is black and dotted, with text. The popout's legend shows them.
  - Cut goes through the material: each plate's outline, and each building layer.
  - Score is a light placement guide: the outline of the plate that goes on top, the site boundary, and the footprints of the buildings that stand on that plate. Each footprint carries the building's number.
  - Engrave is the part numbers (a building of several layers reads 12-1, 12-2…), and a small **name plate** with the project name, the scale, a scale bar and a north arrow.
- **Downloads:** **SVG** and **DXF** at cutting size (1 unit = 1 mm; the DXF is in millimetres on layers CUT, SCORE, ENGRAVE and SHEET, with dashed and dotted line types), and a **parts list** (CSV) with each part's size, thickness, layers and sheet. With more than one sheet, SVG and DXF come as a zip with one file per sheet and the parts list. Each sheet's caption carries the project name, the scale and the data attribution.
- **Warnings** say when a part is bigger than the sheet (it gets a sheet of its own), when buildings are too small to cut at the chosen scale, when the ground is flatter than one plate, and when the cutting job is long.
- Lines follow the true edge of each part: add your cutter's kerf offset in its own software. Roads and water are not drawn on the plates yet.
- The planner loads only when the tab is first opened. It runs in your browser and contacts no service. English, German and Arabic.
- Tests check that the base plate is cut at the true size for the scale, one plate per thickness-worth of height, building layers add up to the height, parts never overlap or leave the sheet, the SVG and DXF agree and parse (including the line styles), and the zip and parts list.

## v0.21.0 — Demolish or replace a building

(v0.19.0 is the roof colours release and v0.20.0 is placing your own 3D model.)

- **Demolish a building:** select it (on the 2D map or in the 3D view) and press **Demolish** in its card. It leaves the map, the 3D view, the shadows, every analysis, the metrics, the report and all 2D and 3D exports. The building's parts go with it.
- **Replace a building:** **Replace…** asks for the new height, then either **Draw new footprint** (click the corners on the 2D map; double-click, Enter or a click on the first corner finishes; Backspace takes back a corner; Esc cancels) or **Keep this footprint** to rebuild on the same outline. The old building is demolished and the new one takes its place, as one step. An outline with fewer than three corners, under 4 m², or that crosses itself is refused with a message and can be corrected.
- **New buildings** are drawn like any other, take the use and name of the building they replace, can be given another height in their card, and can be removed again.
- **Site changes** card (right panel): lists the demolished buildings, each with **Restore** (it comes back with any height you had set), and the new buildings, each with **Remove**.
- Edits are saved with the project (this browser and the `.opensite.json` file) and applied again when the site context is reloaded. **Reset** and clearing the site data also clear them.
- The user guide (English and Arabic) has a new section, "Demolish or replace a building". The interface text is in English, German and Arabic.
- No new service is contacted and nothing new is stored beyond the project's own data.

## v0.20.0 — Place your own 3D model on the site

(v0.19.0 is the roof colours release.)

- **Your 3D models** in the left panel: **Add a 3D model…** reads a **GLB, glTF (one self-contained file), OBJ or STL** file of up to 50 MB and 500,000 triangles and stands it in the middle of the site. The file is read in your browser and kept there (IndexedDB); it is never uploaded. Up to eight models.
- **Move, turn, resize.** Drag the round **3D** handle on the 2D map to move a model; **Heading** (degrees clockwise from north), **Scale** (%) and **Raise** (metres off the ground) are in the panel, with **File units** (m, cm, mm, ft, in) and **Up axis** (Y or Z) for files drawn in other conventions. The **Size** line shows the result in metres. The model stands on the lowest ground under it.
- **It casts shadows and counts in the analysis.** For the map and every analysis (shadows, sun hours, shade through the day, facade sunlight, sky view, traffic noise, sections and the Metrics tab) a placed model is read as a few stacked footprints (up to 24 bands, each with a base and a top), the way the app already reads buildings that float or step. Edges are up to one grid cell (25 cm to 1 m) generous, so shadows err on the safe side. In Metrics it counts as one building, with floor area worked out from its volume. Footprints of a model are not editable as buildings: the building inspector sends you to the panel instead.
- **3D view:** the model is drawn as itself, with the colours and textures of the file (plain clay in the Clay facade mode, wireframe in Wireframe), standing on the terrain, casting and receiving the sun's shadows, and cut by the isometric section like the rest of the model.
- **3D exports:** OBJ, STL, GLB, Rhino (.3dm) and SketchUp (.skp) contain the model's own triangles, standing on the ground with its raise (smooth, stepped or flat ground as chosen). 2D drawings show its stepped outline. A model outside the loaded area stays in the list but is not in the analysis or the exports until the site covers it.
- **Saved with the project:** in this browser, and inside `.opensite.json` (the file grows by the size of each model; older files open as before).
- The "What we store" page names the saved models (English, German and Arabic), and **Clear my data** removes them. The user guide (English and Arabic) has a new section, "Place your own 3D model". No new service is contacted.
- Fix: the 3D exports no longer fail on a building layer with more than about 100,000 triangles (a loop replaces a spread in the OBJ and GLB writers).

## v0.19.0 — Roof colours from aerial imagery

(v0.18.0 is the satellite tile cache, PR #26.)

- **Tint buildings with their roof colour** (off by default), a new switch under the basemap picker while Liberty (3D) is chosen, and next to the facade styles in the 3D model view. Switched on, GravityMap reads the colour of each building's roof from Esri World Imagery and mixes 65% of it into the 3D building, so a street of identical grey boxes picks up the real variety of cream, grey, red and brown roofs. A selected building keeps its selection colour, and diagram colours win while a building diagram is shown.
- **How a colour is read:** the imagery tiles that cover the site's buildings (zoom 18, or coarser for a very large site) are fetched in a Web Worker. Per footprint, the pixels two pixels in from the edge give the median red, green and blue, so a water tank, a solar panel or a car park does not pull the colour. Deep shadow is left out, and a footprint that is mostly shadow gets no colour and keeps the style's own. A site of 180 buildings in Amman took about one second.
- **Limits, said plainly:** aerial photos are taken slightly off vertical, so the roof of a tall building sits away from its footprint and its colour can come from a neighbour or from shade. The tint is a hint of the real roofs, not a photograph of them. The 3D walls take the same tint: MapLibre extrusions, and the 3D model's walls and roof, have one colour per building.
- The imagery host (Esri) is already listed in the privacy policy; its entry now also says roof colours. Nothing is requested until the switch is on, and nothing is stored beyond the browser's usual cache. English, German and Arabic.
- New script `scripts/check-overture-attributes.mjs` counts which building attributes Overture fills in around a place. Around Amman, none of the facade or roof material and colour attributes are filled in at all (0 of 27,580 buildings; storeys 2.7%, building type 10%), and in Trier and Luxembourg they are under 1%. That is why roofs are read from imagery and not from tags. Details in `docs/ENDPOINTS.md` §2.2d.

## v0.18.1 — Panels never scroll sideways, and map labels follow the layer list

- **Side panels no longer scroll sideways.** A long satellite source name (for example "Esri High-Res Aerial (0.3m)") was widening the left panel. Dropdowns now clip a long name with an ellipsis, and the left panel clips overflow like the right one.
- **Landmarks, shops and stops no longer show on the map by themselves.** Liberty and Bright draw their own point-of-interest labels outside the layer list, so switching layers off did nothing to them. They are now hidden, and the **Facilities** and **Businesses** rows draw those places when you switch them on. Street, water and place names from the basemap are unchanged.

## v0.18.0 — Satellite imagery loads faster

- Satellite and aerial imagery you have looked at is reused instead of downloaded again, also after switching basemap or imagery source.
- **EOX Sentinel-2 and the Rhineland-Palatinate orthophotos** are kept in this browser, so they also load at once after a reload. Kept until you use **Clear my data**, refreshed after 30 days, at most 4,000 tiles (about 100 MB).
- **Esri imagery is never stored.** Esri's terms don't allow harvesting or self-hosting its tiles, so they are only held in memory while the tab is open.
- The **export dialog** now says, while imagery is on, that satellite imagery is shown on the map only and is not in exported files (for Esri, because its terms don't allow redistributing it). No export has ever included the imagery.
- The "What we store" page names the stored imagery (English, German and Arabic). No new service is contacted.

## v0.17.1 — Satellite imagery under the 3D buildings

- **Fix:** in the Liberty (3D) map, satellite imagery no longer covers the basemap's own 3D buildings. The imagery now sits below the first extruded building or GravityMap layer, so buildings stand on top of the photo. 2D basemaps are unchanged.

## v0.17.0 — User guide

(v0.15.0 is the surface temperature release and v0.16.0 is terrain in 3D.)

- A new **user guide** at `guide/index.html`, opened from **Help → User guide**. It walks through every part of GravityMap with screenshots: finding a place, drawing the site, loading its context and building heights, parcels, date and time, the layer list, building diagrams, satellite and land cover layers, every Analysis tool (terrain, sun and shadows, wind, shade through the day, facade sunlight, sky view, traffic noise, walkshed), the Diagrams and Metrics tabs, the 3D model and camera views, sections and the isometric cut, the Explode tab, every 2D and 3D export, the site report, projects and settings, keyboard shortcuts, data sources, and common questions.
- The guide is a static page next to the app, in the app's look, with light and dark colours. Like the legal pages, it runs no scripts and loads nothing from other sites.
- The screenshots show a site on Jabal Amman, Jordan, and are kept in `public/guide/img/` as WebP. They were taken in v0.15.0, before surface temperature and terrain in 3D.
- The guide is also in **Arabic** (`guide/ar.html`), written right to left. In Arabic, **Help → User guide** opens it; in English and German the menu opens the English guide and says so.
- The Arabic guide shows **pictures of the Arabic app** (`public/guide/img/ar/`), laid out right to left, taken of the same Jabal Amman site. `scripts/capture-guide.mjs` takes them: it opens the app in a language, searches the site, loads its context and saves each picture cropped to what it shows. It needs the dev server and network access to the map data hosts; run `node scripts/capture-guide.mjs --locale ar --out public/guide/img/ar` (add `--only name,name` to retake some).
- Tab pictures are cropped to their content, and the single-panel pictures (wind, diagrams, metrics, views, report) show at panel width instead of stretched across the page.
- A unit test checks that every picture in both guides ships with it and has a description, that every link inside a page lands on a heading, and that the Arabic guide has the same sections and pictures as the English one.

## v0.16.0 — Terrain in 3D

(v0.15.0 is the surface temperature release.)

- **Terrain relief in the Liberty (3D) map:** the ground is raised to its real height, so hills and valleys show when you tilt the map. Roads, labels and the 3D buildings sit on the slopes, with light hill shading and a soft sky at the horizon.
- Under the basemap picker, while Liberty is chosen: **Show terrain relief** (on by default) and **Exaggeration** (× 1, × 1.5, × 2 or × 3; × 1.5 by default). Both are remembered in this browser.
- **Ground height under the cursor:** the status bar adds the height above sea level next to the coordinates, for example "ground 144 m". It gives the true height whatever the exaggeration.
- **3D exports: smooth, stepped or flat ground.** **Stepped terraces** shapes the ground like a cardboard site model: flat terraces every 0.5, 1, 2 or 5 m with vertical risers between them. Buildings, roads, water, green and contours sit on the terraces.
  - With a base, the stepped ground is a closed solid, so it 3D-prints.
  - It works in every 3D format (3DM, SKP, OBJ, STL, GLB).
- Older settings still work: "flat ground" is the same as before.
- The relief uses the same AWS Terrain Tiles as the hillshade, so no new service is contacted. The status bar credits them while relief is shown.
- English, German and Arabic.

## v0.15.0 — Surface temperature

- A new **Surface temperature** row in the **Satellite & land cover** group: how hot the ground and roofs get, from a clear Landsat 8 or 9 scene (30 m cells). Scenes from the warm season come first (June to August north of 15°, December to February south of −15°), newest first, within the last two years; a scene cloudy over the site is skipped for the next.
- Colours run from the coolest to the hottest ground in the area, so differences show in any season; the key gives both ends in °C, the scene's date and time (UTC) and the mean. It says plainly that this is the ground surface on one day, not the air temperature.
- Read in the data worker the first time the row is switched on, fetching only the part of the scene that covers the site and its context. Exports to SVG, PDF and PNG as an image with the Landsat credit; DXF leaves it out like the other satellite layers.
- One new storage host, listed in the privacy policy: Planetary Computer's copy of Landsat on Azure, with the same free, anonymous access token as land cover.
- This is v0.15.0 because v0.14.0 is the Site sections PR (#21).

## v0.14.0 — Site sections

(v0.13.0 is the satellite layers release.)

- The **Section** tab is built. Draw up to four section lines (A to D) across the site: **+ Draw section**, then click the start and the end on the map (Esc cancels). Each line is cut to the loaded area.
- The first line is a **long section**; a later line across it (more than 45°) is a **cross section**. Each row shows its letter, kind and length, with ⇅ to look the other way and × to remove it.
- On the map, each line is drawn in clay with its letters at both ends (A and A′) and short ticks showing which way the section looks. Click a line or a letter to show its section.
- **The section drawing** opens under the map for the chosen line:
  - the ground cut along the line, filled in poché;
  - buildings the line cuts through, outlined heavily;
  - buildings up to 60 m behind the cut, in a lighter tone, fading with distance;
  - the site's stretch marked in clay;
  - the letters at both ends, ground elevations in metres above sea level, a scale bar, and the relief.
- **Relief** exaggerates the ground in the drawing (× 2 by default, or × 1 or × 3). Buildings keep their true height on the raised ground.
- **SVG** and **PNG** buttons download the drawing (PNG at twice the size, both in the light colours).
- **Isometric cut:** with two crossing lines, the 3D model is cut along them and the quarter nearest the camera is taken away. The cut faces are filled: the ground in poché and the buildings cut through in clay. **Turn the cut** takes away another quarter. The cut shows while the Section tab is open.
- Section lines are saved with the project, in the browser and in the project file. Clearing the site boundary removes them.
- Heights you change on a building show in the sections at once. Without terrain, the ground is drawn flat and the drawing says so.
- Nothing new is downloaded: sections use the terrain and buildings already loaded with the site.
- English, German and Arabic.

## v0.13.0 — Satellite layers: land cover and vegetation

- A new **Satellite & land cover** group in the layer list:
  - **Land cover:** what covers the ground in 10 m cells (trees, shrubs, grass, crops, built-up land, bare ground, water, wetland and more), from ESA WorldCover 2021. Its key lists the share of each class in the area shown.
  - **Vegetation (NDVI):** how green the ground is, from the newest Sentinel-2 scene of the last year that is clear over the site. Clouds, cloud shadow and snow are left blank. Its key gives the date of the scene, the mean NDVI and the share of healthy vegetation (NDVI 0.4 and above).
- Both are read in the data worker the first time their row is switched on, fetching only the part of each satellite file that covers the site and its context, then kept for the site.
- The map credits ESA WorldCover and Copernicus Sentinel data while a layer is on, and so do SVG, PDF and PNG exports, which include the layers as images. DXF has no raster layer, so it leaves them out.
- New outside services, listed in the privacy policy: Earth Search (Element 84) to find Sentinel-2 scenes, the Sentinel-2 files on AWS, and Microsoft Planetary Computer for land cover. Planetary Computer gives a free, anonymous access token for each session: no account and no key.
- **Not added yet:** flood hazard, population and tree canopy height. Their licences are open, but their servers don't let a browser read the files (no CORS). They can come later through the optional CORS proxy, or from a copy that allows it.
- **Fix:** land use, green space and water are now cut to the site and its context. Before, a large polygon that only touched the site (Overture has some that cover a whole town's surroundings) was kept whole up to the edge of the map tiles it came from, and showed as a pale rectangle several kilometres wide.
- This was planned as v0.12.0 and renumbered, because v0.12.0 is the Explode tab.

## v0.12.0 — Explode tab

- A new **Explode** tab turns the 3D view into an exploded axonometric. Opening it switches to 3D, turns the camera to the axonometric, frames the whole stack and folds the inputs panel away for room (the › button on the left brings it back). Leaving the tab puts the model and the panel back as they were.
- **Mode: Explode layers.** The site is lifted apart into four solid square plates, cut to the site and its context: terrain at the bottom, then roads and green, buildings, and sunlight on top.
  - **Terrain:** the ground in relief with its contours, and solid walls where the plate is cut. **Relief** exaggerates it (× 1, 1.5, 2 or 3).
  - **Roads · green:** streets in white, green space and water in colour, rail and waterways as lines.
  - **Buildings:** low blocks, site buildings darker than the context, with the site boundary dashed in clay.
  - **Sunlight hours:** the sunlight-hours bands as a clay wash when they have been worked out in the Analysis tab, otherwise the shadows at the set time.
- **Mode: Stack diagrams.** Add diagrams to a stack, top first, with Add or by dragging them into the box: **Heights** (buildings coloured by height), **Shadows** at the set time, **Sunlight hours** and **Wind** for the chosen season (the wind rose as petals over the site). A diagram whose data is not there yet says where to get it.
- Each plate is numbered and named beside the stack with a line to its corner and a data line under it, e.g. "03 Buildings · 191 in site", "01 Terrain · contours · 2 m". **Number the plates** turns this off.
- Plates can be switched off, and reordered by dragging the ⋮⋮ handle (or with the arrow keys on it). The **Gap** slider sets the height between plates; the first gap suits the size of the site.
- **Views:** six slots under the stack. **+ Save** keeps the current camera with a small picture, and a view saved here also keeps the plates, gap and mode, so choosing it later brings the stack back exactly. **Export views as PNG** renders every saved view at twice the screen size and downloads them. Views saved in the Views tab show their pictures here too.
- The status bar shows the view and the gap ("3D · Axonometric · plates 80 m apart"). 3D model export is off while the layers are exploded; close Explode to export.
- English, German and Arabic.

## v0.11.0 — Buildings in depth

- A new **Buildings** group in the layer list holds the buildings (figure-ground) and four building diagrams:
  - **Height bands:** under 6 m, 6–10, 10–15, 15–25, 25–40, and 40 m and over.
  - **Floors:** 1, 2, 3, 4–5, 6–8, and 9 and over.
  - **Building use:** residential, commercial, industrial, public, education, religious, transport, agricultural and other.
  - **Building age:** before 1919, 1919–1945, 1946–1970, 1971–1990, 1991–2010, and 2011 and later. Few sources give a year, so this is often empty.
- One diagram shows at a time: switching one on switches the others off.
- Each diagram only shows what the data says. Heights the app guessed from a building's class or a default, and floors set by a regional default, count as no data and draw light grey.
- While a diagram is on, its row shows a key with the number of buildings in each class, and how many buildings have data at all.
- In 3D, the building massing takes the diagram's colours.
- SVG, PDF, PNG and DXF exports include the diagram that is on, as its own layer, with the key in the DXF info block.
- Nothing new is downloaded: the diagrams use the buildings already loaded with the site.
- No new cadastre feeds yet. Each needs its own licence check, so they will come in later releases, one country at a time.

## v0.10.0 — Facilities, businesses and utilities

- Three new groups in the layer list, each row a category drawn on the map as a coloured dot with a white icon (from zoom 15):
  - **Facilities:** education, health, culture & heritage, places of worship, sport & leisure, public services, public transport stops, parking & transport services.
  - **Businesses:** food & drink, retail, banking & finance, offices & services, hotels & lodging.
  - **Utilities & infrastructure:** power lines, pylons & poles, substations, power generation, masts & telecom, tanks & reservoirs.
- Places come from Overture Maps places, and transit stops and utilities from the infrastructure layer of Overture base (OpenStreetMap). Both come from the same host as the buildings and streets, so nothing new is contacted and the privacy policy is unchanged. They are fetched once per site, the first time a row of these groups is switched on, covering the site, its context and the 15-minute walk around it. Closed places and doubtful listings (confidence under 0.5) are left out.
- Click a dot to see its name and what it is, e.g. "Health · Dental clinic".
- These groups draw over the site layers and under the street and place names. Like the other rows, each can be recoloured, renamed, reordered within its group and saved with the project.
- **Walking catchment:** under the street lengths, a table now counts the facilities and businesses within a 5, 10 and 15-minute walk, by category. A place counts when a street reached on foot passes within 60 m of it.
- SVG, PDF, PNG and DXF exports include the rows that are on: one layer each, with places as dots (CIRCLE entities in DXF, with the name as a tooltip in SVG) and power lines as lines. The drawing credits Overture places and Overture base where used.
- The layer list says where these rows come from, shows while they load, and offers to try again if loading fails.

## v0.9.0 — Layer groups and detailed site context from the map tiles

- The layer list is now split into groups that fold open and shut, each showing how many of its layers are on:
  - **Sun & shadows:** sun path, facade sunlight, shadows at a second time, cast shadows and sunlight hours.
  - **Wind:** prevailing wind.
  - **Site context:** buildings, streets, railways, plot boundaries, water, green space and land use.
  - **Everything else:** walking catchment, traffic noise, sky view, contours, slope and relief shading.
  - Then the map-tile groups: **Labels**, **Boundaries**, **Street network**, **Water** and **Green & open space**. These start folded, and each has an eye to switch the whole group on or off.
- Drag a row, or use the arrow keys on its handle, to reorder it inside its group; the higher row draws on top. Layers of different groups keep their places on the map, so shadows still fall between the streets and the buildings.
- 44 new sub-layers are read from the OpenFreeMap tiles the map already loads, so nothing new is downloaded:
  - **Street network:** motorways, main roads, streets, service roads, footpaths, cycleways, steps, ramps, bridges, tunnels, tram, subway, railway, railway land, ferries, cable cars, runways and piers.
  - **Water:** sea, lakes, ponds, rivers, canals, streams, drains and swimming pools.
  - **Green & open space:** woodland, grass, farmland, wetland, sand, ice, parks and gardens, sports and play areas, nature reserves, cemeteries and historic sites.
  - **Boundaries:** administrative boundaries and protected areas.
  - **Labels:** street, water, place and park names.
- Every sub-layer is off until you switch it on. Each row has a colour swatch you can change, a short note on what it shows, an eye, a name you can edit, and a handle to drag it up or down inside its group. Notes are in English, German and Arabic.
- Ground cover, water, streets and boundaries draw under the site layers. Names draw over them.
- The sub-layers work on every basemap, the blank diagram basemap too. There the tiles are added only once a sub-layer is switched on, with their credit.
- Which sub-layers are on, and their order, names and colours, are saved with the project. Projects from earlier versions open with them all off.
- SVG, PDF, PNG and DXF exports include the sub-layers that are on. Each is its own Inkscape layer or `CTX_…` DXF layer in the colour shown on the map. Names come out as text, once per street rather than once per tile piece. Export reads the tiles the map has loaded, so the site should be in view when you export.

## v0.8.1 — Shadows for the whole day, ready ahead of the slider

- Once a site is loaded, a second background worker works out the cast shadows for every step of the time slider (05:00 to 21:00, every 5 minutes) for the study date. It starts at the time shown and spreads outward, every 15 minutes first and then the 5-minute steps between, following the slider if you jump. Moving the slider or playing the day to a time that is ready shows its shadows at once instead of waiting for them to be computed; on a 1,600-building test site a move went from about 0.6 s to no wait, and the whole day was ready in under 30 s.
- A line under the time slider says how much of the day is ready while it is being worked out.
- Shadows at a second time also come straight from the worked-out day when that time is ready.
- The day starts over when the site, a building height or the date changes, and nothing is worked out while shadows are hidden. The buildings are sent to that worker once per site, not with every time.

## v0.8.0 — Every overlay is a layer; facade sunlight on the map

- The layer list now holds everything the map can draw, not just the site context: cast shadows, shadows at a second time, sunlight hours, sun path, prevailing wind, walking catchment, contours, slope and relief shading. Drag any row to change what draws on top; rename it; show or hide it. Saved layer orders from earlier versions keep their order and get the new rows next to their default neighbours.
- New map layers, worked out in the background the first time they are switched on:
  - **Facade sunlight:** every outer wall coloured by its clear-sky direct sun for the chosen day (kWh/m²). Walls built against a neighbour keep only the part above it.
  - **Sky view factor:** a grid over open ground, dark where enclosed and pale where the sky is open.
  - **Traffic noise:** a daytime dB(A) grid over open ground, from the road classes.
  - **Prevailing wind:** the wind rose drawn round the site as petals with N/E/S/W letters, in place of the floating card.
- Layers that need a choice first (shadows at a second time, walking catchment) show a set-up button that opens their tool in the Analysis tab.
- Layer names follow site-analysis practice: Buildings (figure-ground), Streets & access, Green space, Plot boundaries and so on. Under each name, a short note says what the layer shows; while an overlay is on, the note becomes its legend with the range and unit (dB(A), kWh/m², sky view 0–1, hours of sun, slope classes, walking minutes). English, German and Arabic.
- Traffic noise, sky view and facade sunlight are worked out again when a building height is overridden, so they always match the heights on the map.
- An overlay that cannot be worked out says so on its row, with a button to try again, instead of staying blank.
- SVG, PDF, PNG and DXF exports include the overlays that are on: facade sunlight, traffic noise, sky view, wind petals, walking catchment, sun path and shadows at a second time. Each is its own Inkscape layer or DXF layer, coloured as on the map, and the DXF info block lists what each colour range means.
- The export dialog reads shadows, sun hours, slope and the overlays each time it opens. Before, it kept what was on when it first opened.

## v0.7.0 — Phase 11: camera presets and saved views

- The Views tab is built. Its four camera presets open the 3D view:
  - **Free orbit:** the perspective from the south-east used so far; Reset camera returns to it.
  - **Axonometric:** a true parallel projection from the south-east at the isometric angle (35.26°), so lengths along each axis compare. Orbit and zoom keep it parallel.
  - **One-point:** a level view due north from the south edge at rooftop height. East–west lines stay horizontal; north–south lines meet in the middle.
  - **Two-point:** a level view from the south-east corner. Verticals stay vertical and both street directions recede to the horizon.
- Up to six saved views keep the camera as it is (position, target, lens, parallel zoom) under a name. One click brings a view back and opens the 3D view if needed. Saved views are stored with the project in this browser and in project files.
- The 2× and 4× PNG exports render through the chosen camera, axonometric included.
- The 3D camera can now tilt down to the horizon, so level views stay level when you orbit.

## 0.6.3

### Fixed
- Section, Explode, Views, Fabricate and Report tabs now open with an uppercase section title and the same top spacing as the other tabs, as in the redesign, instead of text pressed against the tab bar.

## v0.6.2 — Even spacing in the boundary tools

- The Circle · Rectangle · Polygon · Edit switch in the Site section had equal-width boxes, so short labels floated in wide boxes and "Rectangle" was squeezed against its edges. Each label now has the same space to its box edges, in English, German and Arabic, and uses the panel's 12 px text like the switch below it.

## v0.6.1 — Even text sizes in the panels

- The tools in the right panel (terrain, sun study, wind rose, diagram styles) and the dialogs used text sizes meant for a 16 px base. Since the v0.2.17 restyle set the base to 12 px, these sizes rendered at 8–11 px in about twenty different sizes.
- All of them now use the panel's three sizes, like the left panel: 12 px for text, 11 px for labels and hints, 13 px for names. Large figures are 14–18 px.
- The export dialog, the project and help dialogs, the building inspector and the 3D overlays follow the same scale.

## v0.6.0 — Phase 10: traffic noise and walkshed

- Two new tools in the Analysis tab, each loaded when you open it:
  - **Traffic noise:** a first estimate of road noise on open ground from the class of each loaded road: the mean, the range, the loudest kind of road, and how much ground is quiet (below 55 dB(A)), moderate or loud (65 dB(A) and above). No traffic counts, and buildings, walls and rail are not counted; the panel says so.
  - **Walkshed:** the streets and paths you can walk along from the middle of the site in 5, 10 and 15 minutes, drawn on the map in three colours, with the length of street in each. It fetches the streets within 1.4 km and works the routes out in the browser; no routing server. If those streets cannot be fetched, it uses the site's own streets and marks cut-short figures with ≥.
- Design notes: where to put quiet rooms and gardens, and how much street lies within a short walk (or that the middle of the site needs a path).
- New text is in English, German and Arabic.

## v0.5.0 — Phase 10: shade through the day

- New tool in the Analysis tab, **Shade through the day** (its code loads when you open it):
  - a bar chart of how much open ground on the site is in building shade at each hour the sun is up, on the day set in Date · Time; the current hour is highlighted;
  - **Compare with another time:** pick a second time on the same day. Its shadows appear on the map as a dashed clay outline next to the usual shadows, and the panel splits open ground into shade at the first time only, the second only, both, and sun at both.
- A design note names the sunniest and shadiest hours for open ground.
- Flat ground is assumed; the counts are computed in the background.
- New text is in English, German and Arabic.

## v0.4.0 — Phase 10: facade sunlight and sky view

- New in the Analysis tab, each closed until you open it (its code loads then):
  - **Facade sunlight:** a rose of direct sun on walls by the direction they face, in kWh/m² for the day set in Date · Time. It also gives the sunniest direction, the mean over the site's walls, the wall area and the total. Walls built against a neighbour count only where they rise above it.
  - **Sky view:** how much sky open ground on the site sees (0 to 1), computed in the background from the loaded buildings. It shows the mean, the range and the share of enclosed, partly open and open ground.
- Both have a design note: which walls to shade and which suit even light; and what the openness means for daylight and shelter.
- Clear sky and direct sun only: the facade rose does not count shade from buildings across the street, and the sky view does not count trees. The panels say so.
- New text is in English, German and Arabic.

## v0.3.0 — Phase 10: Metrics tab and design notes

First release under Semantic Versioning: a release with new features raises the middle number.

- The Metrics tab has a Density section for the drawn site:
  - buildings on the site, footprint, estimated floor area and floor area ratio;
  - mean and tallest height, length of roads and paths;
  - site coverage and open ground as bars.
- Only the parts of buildings inside the site count. Floor area uses the floor count, or the height divided by 3 m.
- Design notes: a plain sentence of advice under a result. Density gets one by how built-up the site is, and the wind rose gets one naming the prevailing wind and the sheltered side (or still air when calm hours pass 20 %).
- The Metrics code loads only when the tab is first opened, so the first download stays at about 490 KB.
- New text is in English, German and Arabic.

## v0.2.18 — Phase 9: real version in the top bar

- The badge next to "GravityMap" shows the app's version from `package.json` (now "v0.2.18") instead of a fixed "v1.0". It updates on its own with each release.

## v0.2.17 — Phase 9: Gamut Panel UI look

- The app now uses Gamut Panel UI, the base of the GravityMap UI design system:
  - Montserrat at 400 and 500;
  - the Gamut dark (#2b2b2b) and light (#f0f0f0) grounds;
  - hairline segmented controls and flat sections with small uppercase headings;
  - the primary button in the text colour.
- About 180 hard-coded slate and blue colours in the panels and dialogs now use the design tokens, and bold text is capped at 500.
- The top bar has the logo mark, the name and the place.
- The map controls follow the "GravityMap App Redesign" canvas:
  - zoom buttons top left;
  - a sun card top right, with the north arrow (click to turn back to north), "Sun 214° · 52° high" and the study date and time;
  - the scale bar bottom left;
  - Plan · Satellite buttons bottom right. The satellite source picker stays in the Site section.
- The site outline is clay instead of blue.
- The Site section has a Circle · Rectangle · Polygon · Edit switch, plain fields and "Load site context" as the primary button.
- The status bar shows the building height mix ("heights: 61% measured · 28% floors · 11% default") instead of a second scale bar.
- New strings are in English, German and Arabic.

## v0.2.16 — Phase 9: German and Arabic for the export dialog

- About 120 hard-coded English strings in the export dialog now come from the dictionaries:
  - layer names, format hints, paper and 3D options;
  - the 3D summary panel, the footer and the buttons;
  - error messages.
- Paper orientation now shows in the chosen language in the header and footer.
- The wording is plainer as well, for example "Export the site" instead of "Export Architectural Site".
- Still in English: product and file-format names (Rhino, SketchUp, OBJ, glTF …) and style preset names.
- The guard test covers the export dialog too.
- With this, the Phase 9 work is done.

## v0.2.15 — Phase 9: German and Arabic for the workspace

- About 110 strings that were written straight into the components now come from the English, German and Arabic dictionaries:
  - building inspector;
  - status bar;
  - search box;
  - map overlays and navigation hints;
  - 3D view toolbar, info strip and empty state;
  - project dialog, keyboard shortcuts and data-sources table.
- Building uses ("Residential", "Commercial" …) and sunlight phases ("Golden hour" …) are translated for display only. The values the app stores and compares stay the same.
- A unit test checks that the former English strings do not come back.
- Still in English on purpose: dataset names, licence names and attribution credits, which must be shown as the provider gives them. The export dialog follows in v0.2.16.

## v0.2.14 — Phase 9: diagram presets as tiles

- The Diagrams tab opens with "Diagram presets": name the current map and save it as a preset. A preset keeps the style and the layer list (order, names, which layers show).
- Saved presets show as tiles with a colour strip; one click applies the style and the layer list again. Each tile has a delete button with a confirmation.
- Presets are saved in this browser only (`gravitymap:custom-style-presets`, already listed on the "What we store" page). Style JSON export and import stay in the Map style section and carry the style only.

## v0.2.13 — Phase 9: layer list

- A Layers list in the left panel: drag a layer, or use the arrow keys on its grip, to reorder. The list order is the draw order on the map: the top layer is drawn on top. Shadows stay under the buildings; the site boundary stays on top.
- Type in a layer's name to rename it. A colour chip per layer changes its main colour in the current style.
- Show or hide each layer, with its feature count once site data is loaded.
- Order and names are kept in the browser project; order, names and colours are saved in `.opensite.json` files (`layerList`). Project → Reset site and style resets the list too.
- "Load site data" moved into the Site section.

## v0.2.12 — Phase 9: exact site sizes

- "Exact size" in the Site section: choose Rectangle or Circle, type the width and depth in metres, and place the shape at the map centre. A circle with different width and depth becomes an ellipse.
- A live area readout under the fields updates as you type and turns red above the 900 ha limit.
- The circle's polygon is sized so its area equals the true circle area (within 0.2%, tested).

## v0.2.11 — Phase 9: one Date · Time control

- A Date · Time section in the left panel, between Site and Layers: date, the solstice and equinox presets, a time slider, quick times, solar noon, and "Play the day", which steps through the day.
- It drives every sun tool: shadows, sun path, sun hours and the 3D view's sunlight. The Sun panel no longer has its own date and time controls.
- A test fails if any other tool adds its own date or time control.

## v0.2.10 — Phase 9: dark and light themes

- A Dark / Light switch in the top bar. The choice is remembered (`gm.theme`, already listed on the "What we store" page); without one, GravityMap follows the system setting. The welcome screen follows the same choice.
- Panels, menus and dialogs read well in both themes. The map and exported sheets keep their fixed map palette.

## v0.2.9 — Phase 9: three-column workspace

- Top bar: Project, Style, Sources and Help menus, 2D/3D, language, Save (downloads the project file) and Export. The menus work with the keyboard (arrow keys, Esc).
- Left panel, top to bottom: Find a place, Site, Layers. The search moved here from the top bar.
- Right panel: eight study tabs in a fixed order: Diagrams · Analysis · Metrics · Section · Explode · Views · Fabricate · Report. Diagrams holds the map style, Analysis holds terrain, sun and wind, Metrics holds the key figures, and Report opens the export dialog. Section, Explode, Views and Fabricate say what is coming.
- Status bar: building and road counts once site data is loaded, next to the Overture release.
- The tour and Help paths follow the new layout. English, German and Arabic.
- Still to come in Phase 9: the Date · Time control, the theme switch, exact size fields, the layer list, saved presets and the remaining translations.

## v0.2.8 — Phase 9: first-run tour

- After the welcome screen on a first visit, GravityMap offers a one-minute tour. Six steps highlight search, drawing the site, loading context, the analysis panel, export and Help.
- Help → About has a "Take the tour" button. The tour is not offered again once finished, skipped or declined (`gm.tour`, listed on the "What we store" page).
- English, German and Arabic; keyboard accessible. Loaded only when needed, so the first download is unchanged.

## v0.2.7 — Phase 9: privacy and legal pages

- Privacy policy, "What we store" and terms of use pages in English, German and Arabic (right to left), as static pages in `public/legal/` generated by `npm run legal`. Nothing is added to the first download.
- The privacy policy names Mundooo as controller, lists every outside service with its servers, purpose, location and privacy policy, and explains legal bases, transfers, retention and rights. The terms are governed by Jordanian law.
- "Clear my data" in Project settings and on the "What we store" page: deletes GravityMap's own browser storage after a confirmation.
- Welcome screen: a storage notice ("Saved only in this browser. No cookies, no tracking.") with a Privacy link. Help → About and the status bar link to the pages too.
- Tests: every storage key and every allowed outside origin must be listed on the pages; "Clear my data" leaves other sites' data alone.
- The contact email is not yet filled in.

## v0.2.6 — licence holder

- `LICENSE`: copyright holder is now Mundooo.

## v0.2.5 — MIT licence file

- Added the `LICENSE` file (MIT, © 2026 GravityMap Contributors); `package.json` already declared `"license": "MIT"`.
- README: new "License" section linking to `LICENSE` and `docs/LICENSES.md`.
- Help → About now names the MIT License (EN, DE, AR).

## v0.2.4 — Phase 9: free and open source note

- Welcome screen: "Free and open source." now opens the data sources line (EN, DE, AR).
- Help → About: a first line "GravityMap is free and open source." (EN, DE, AR).

## v0.2.3 — Phase 9: welcome screen wording

- First use case now reads "Site analysis diagrams for early design and concept" (EN, DE, AR), from edits on the design canvas.
- Removed the "Free and open source." line from the welcome screen in all three languages.

## v0.2.2 — Phase 9: welcome screen content

- The three steps (search, draw, load) are replaced by a short summary of what GravityMap offers and a "Use it for" list for architects: site analysis diagrams for competitions and early design; sun, shadow and wind studies; context models for Rhino, SketchUp and 3D printing; drawings and a site report as SVG, DXF and PDF. In English, German and Arabic.
- "Free, no account needed." is now "Free and open source."
- From review comments on the "Welcome screen" design board.

## v0.2.1 — Phase 9: welcome and loading screen

- A welcome screen built into `index.html` (plain HTML and CSS, Montserrat, GravityMap UI colours) shows before any JavaScript runs. It has the logo, one line on what the app does, three steps, Start, "Free, no account needed", the data sources and "Don't show again".
- The app keeps downloading behind it. Start closes it once the app is ready; before that, it shows real progress (start-up files finished, from Resource Timing) and closes when loading ends.
- It shows on the first visit. "Don't show again" is ticked by default, so returning users go straight to the map; unticking it keeps the screen. Help → About → "Welcome screen" reopens it.
- English, German and Arabic (right to left), picked from the saved language or the browser's. The app now also starts in that language and remembers the language you choose (`gm.locale` in `localStorage`).
- Dark and light, from a saved `gm.theme` or the system setting.
- A modal dialog: Start is focused, Enter and Esc close it, Tab stays inside, and the app behind is `inert`.
- If the app's scripts fail to load, the screen shows a translated message with a Reload button.
- Build: inline scripts are allowed by their SHA-256 hash in the CSP (no `'unsafe-inline'` for scripts). The app stylesheet moves after the welcome markup so the screen paints first. A `strict-origin-when-cross-origin` referrer policy is set.

## v0.2.0 — plan

Covers the work of build phases 9–12. Each delivered change raises the last number (0.2.1, 0.2.2, …) and gets its own entry here.

- Planned Phases 9–12: workspace redesign, analysis, compose and 3D, output.
- Planned privacy and legal pages (GDPR), a storage notice and "Clear my data" (Phase 9).

## v0.1.0

Phases 0–8: map, search and site drawing; Overture data loading; terrain and contours; sun, shadows and wind; styling and 2D exports (SVG, PNG, PDF, DXF); 3D view and 3D exports (OBJ, STL, GLB, 3DM, SKP); parcels, the 7-page site report, EN/DE/AR; hardening, security pass, maplibre v6.
