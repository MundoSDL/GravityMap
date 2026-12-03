// src/ui/tour/tour-state.ts
// State for the optional first-run tour (Phase 9). Kept tiny: the tour itself (Tour.tsx, with
// its steps and texts) is lazy-loaded the first time it is offered or started.
import { signal } from '@preact/signals';

/** 'off': nothing shown. 'offer': the "Take a tour?" card. 'run': the tour itself. */
export type TourMode = 'off' | 'offer' | 'run';

export const tourMode = signal<TourMode>('off');

/** localStorage key: set to 'done' once the tour was finished, skipped or declined. */
export const TOUR_STORAGE_KEY = 'gm.tour';

function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

/** Remembers that the user has seen or declined the tour, so it is not offered again. */
export function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_STORAGE_KEY, 'done');
  } catch {
    // Storage blocked: the offer may come back next visit, which is harmless.
  }
  tourMode.value = 'off';
}

/** Help → Take the tour. */
export function startTour(): void {
  tourMode.value = 'run';
}

/**
 * Offers the tour once, after the welcome screen closes on a first visit
 * (`gm:welcome-closed` from index.html). Returns the cleanup function.
 */
export function installTourOffer(): () => void {
  const onClosed = (e: Event) => {
    const first = (e as CustomEvent<{ firstVisit?: boolean }>).detail?.firstVisit;
    if (first && !tourSeen() && tourMode.value === 'off') tourMode.value = 'offer';
  };
  window.addEventListener('gm:welcome-closed', onClosed);
  return () => window.removeEventListener('gm:welcome-closed', onClosed);
}
