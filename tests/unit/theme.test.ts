import { describe, expect, it } from 'vitest';
import { setTheme, theme, THEME_STORAGE_KEY } from '../../src/ui/theme-state';

describe('interface theme', () => {
  it('applies the theme to the app and the welcome screen and remembers it', () => {
    setTheme('dark');
    expect(theme.value).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-gmw-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    setTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('uses the same storage key as the welcome screen in index.html', () => {
    expect(THEME_STORAGE_KEY).toBe('gm.theme');
  });
});
