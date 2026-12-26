// src/report/pages/index.ts
// The built-in pages of the site report. Each module registers its page when it is loaded. A
// later feature adds a page by writing a module like these and importing it here.
import './cover';
import './key-figures';
import './figure-ground';
import './walkshed';
import './terrain';
import './sun-shadows';
import './sun-hours';
import './sky-shade';
import './wind';
import './climate';
import './noise';
import './sections';
import './sketches';
import './sources';

/** Called by the builder so bundlers keep the imports above. */
export function ensureBuiltInPages(): void {
  // Nothing to do: importing this module registers the pages.
}
