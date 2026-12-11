// src/support/links.ts
/**
 * Pages where people can support GravityMap with a voluntary donation.
 *
 * These are plain outbound links (opened in a new tab, `noopener noreferrer`). There are no
 * embedded widgets, scripts or images, so the browser contacts these sites only when someone
 * clicks. A link with an empty `url` is not shown. Donations give no extra features or rights.
 */
import type { TranslationKey } from '../i18n/index';

export interface SupportLink {
  id: 'kofi' | 'github';
  label: TranslationKey;
  /** A link with an empty address is hidden. */
  url: string;
}

/** Public source code and licence of GravityMap (the AGPL asks us to offer the source to users). */
export const SOURCE_URL = 'https://github.com/MundoSDL/gravitymap';
export const LICENCE_URL = `${SOURCE_URL}/blob/main/LICENSE`;

export const SUPPORT_LINKS: readonly SupportLink[] = [
  { id: 'kofi', label: 'supportKofi', url: 'https://ko-fi.com/mundooo' },
  { id: 'github', label: 'supportGithub', url: 'https://github.com/sponsors/MundoSDL' },
];

/** The links that are set up, in display order. */
export function activeSupportLinks(links: readonly SupportLink[] = SUPPORT_LINKS): SupportLink[] {
  return links.filter((l) => l.url.startsWith('https://'));
}
