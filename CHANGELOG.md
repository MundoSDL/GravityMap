# Changelog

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

Covers all work on Phases 9–12 of `OPENSITE_BUILD_PLAN.md`. Each delivered change raises the last number (0.2.1, 0.2.2, …) and gets its own entry here.

- Planned Phases 9–12: workspace redesign, analysis, compose and 3D, output.
- Planned privacy and legal pages (GDPR), a storage notice and "Clear my data" (Phase 9).

## v0.1.0

Phases 0–8: map, search and site drawing; Overture data loading; terrain and contours; sun, shadows and wind; styling and 2D exports (SVG, PNG, PDF, DXF); 3D view and 3D exports (OBJ, STL, GLB, 3DM, SKP); parcels, the 7-page site report, EN/DE/AR; hardening, security pass, maplibre v6.
