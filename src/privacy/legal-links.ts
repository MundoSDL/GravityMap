// src/privacy/legal-links.ts
import type { LocaleId } from '../i18n';

export type LegalPage = 'privacy' | 'storage' | 'terms';

/** Relative URL of a static legal page in `public/legal/` (built by `npm run legal`). */
export function legalUrl(page: LegalPage, locale: LocaleId): string {
  return `legal/${page}.${locale}.html`;
}
