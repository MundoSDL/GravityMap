// src/ui/theme-state.ts
// Dark and light interface themes (Phase 9). The inline script in index.html picks the theme
// before the first paint (saved choice, else the system setting) and puts it on
// `data-gmw-theme`; the app reads it from there. The map and paper outputs keep their fixed
// map palette in both themes; only the interface around them changes.
import { signal } from '@preact/signals';

export type ThemeId = 'light' | 'dark';

/** localStorage key, shared with the welcome screen in index.html. */
export const THEME_STORAGE_KEY = 'gm.theme';

function initialTheme(): ThemeId {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-gmw-theme') === 'dark' ? 'dark' : 'light';
}

export const theme = signal<ThemeId>(initialTheme());

/** Puts the theme on the document: `data-theme` for the app, `data-gmw-theme` for the welcome screen. */
export function applyTheme(id: ThemeId): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', id);
  root.setAttribute('data-gmw-theme', id);
  root.style.colorScheme = id;
}

/** Switches the theme and remembers the choice. */
export function setTheme(id: ThemeId): void {
  theme.value = id;
  applyTheme(id);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Storage blocked: the theme still applies for this visit.
  }
}
