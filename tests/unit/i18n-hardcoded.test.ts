// Phase 9: the workspace UI shows no hard-coded English in German or Arabic.
// These strings used to be written straight into the components; they now come from the dictionaries.
import { describe, expect, it } from 'vitest';
import { setLocale, t } from '../../src/i18n/index';

const SOURCES = import.meta.glob<string>('../../src/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const FORMER_LITERALS: Record<string, string[]> = {
  'src/ui/BuildingInspector.tsx': ['Selected Building', 'Apply Override', 'Unspecified Use'],
  'src/ui/StatusBar.tsx': ["'Site defined'", 'Mode: {modeLabel}'],
  'src/ui/SearchBar.tsx': ['Search city, address', 'Clear search"'],
  'src/ui/CanvasOverlays.tsx': ['Reset view to North', 'Graphic architectural scale'],
  'src/map/MapView.tsx': ['2D Google Maps Navigation', 'Interactive Site Map'],
  'src/three/ThreeView.tsx': ['No 3D Site Model Loaded Yet', 'Reset Camera<', 'Site Buildings:'],
  'src/ui/ExportDialog.tsx': [
    'Export Architectural Site',
    'Rendering live preview...',
    'Fit to Paper',
    '>Cancel<',
  ],
  'src/app/App.tsx': ['Map and 3D Viewport', 'Loading 3D Architectural Viewport'],
  'src/ui/ProjectAndHelpModals.tsx': [
    '<span>Keyboard Shortcuts</span>',
    'Active Project Title',
    'Required Attribution',
  ],
};

describe('workspace strings are translated', () => {
  for (const [file, literals] of Object.entries(FORMER_LITERALS)) {
    it(`${file} has no former English literals`, () => {
      const src = SOURCES[`../../${file}`];
      expect(src, file).toBeTypeOf('string');
      for (const s of literals) expect(src, s).not.toContain(s);
    });
  }

  it('fills placeholders in every language', () => {
    for (const loc of ['en', 'de', 'ar'] as const) {
      setLocale(loc);
      expect(t('statusMode', { mode: 'X' })).toContain('X');
      expect(t('noticeFileRead', { file: 'a.json', bytes: 12 })).toContain('a.json');
    }
    setLocale('en');
    expect(t('inspSelected')).toBe('Selected building');
  });
});
