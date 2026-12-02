import { beforeEach, describe, expect, it } from 'vitest';
import { stepsFor, TOUR_TEXT } from '../../src/ui/tour/Tour';
import {
  installTourOffer,
  markTourSeen,
  TOUR_STORAGE_KEY,
  tourMode,
} from '../../src/ui/tour/tour-state';

const SOURCES = Object.values(
  import.meta.glob<string>('../../src/**/*.tsx', { query: '?raw', import: 'default', eager: true }),
).join('\n');

const closeWelcome = (firstVisit: boolean) =>
  window.dispatchEvent(new CustomEvent('gm:welcome-closed', { detail: { firstVisit } }));

describe('first-run tour texts', () => {
  it('has the same steps, all filled in, in English, German and Arabic', () => {
    const counts = (['en', 'de', 'ar'] as const).map((l) => TOUR_TEXT[l].steps.length);
    expect(new Set(counts).size).toBe(1);
    for (const l of ['en', 'de', 'ar'] as const) {
      for (const text of [
        ...Object.values(TOUR_TEXT[l]).filter((v) => typeof v === 'string'),
        ...TOUR_TEXT[l].steps.flat(),
      ]) {
        expect(String(text).trim()).not.toBe('');
      }
    }
  });

  it('points every step at an element that exists in the UI', () => {
    for (const step of stepsFor('en')) {
      const testId = /data-testid="([^"]+)"/.exec(step.target)?.[1];
      const cls = /^\.([\w-]+)$/.exec(step.target)?.[1];
      if (testId) expect(SOURCES).toContain(`data-testid="${testId}"`);
      else if (cls) expect(SOURCES).toContain(`class="${cls}`);
      else throw new Error(`unexpected selector ${step.target}`);
    }
  });
});

describe('tour offer', () => {
  beforeEach(() => {
    localStorage.clear();
    tourMode.value = 'off';
  });

  it('is offered after the welcome screen on a first visit only', () => {
    const remove = installTourOffer();
    closeWelcome(false);
    expect(tourMode.value).toBe('off');
    closeWelcome(true);
    expect(tourMode.value).toBe('offer');
    remove();
  });

  it('is not offered again once seen or declined', () => {
    const remove = installTourOffer();
    markTourSeen();
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe('done');
    closeWelcome(true);
    expect(tourMode.value).toBe('off');
    remove();
  });
});
