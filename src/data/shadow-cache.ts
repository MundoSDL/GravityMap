// src/data/shadow-cache.ts
// Shadows for the whole study day, worked out ahead of the time slider (v0.8.1). A second
// analysis worker computes every slider step of the day in the background, starting at the time
// shown and spreading outward, first every 15 minutes, then the 5-minute steps between. Moving
// the slider to a time that is ready shows its shadows at once, with no worker round trip.

/** The time slider's range and step, in minutes from midnight. */
export const TIME_MIN = 5 * 60;
export const TIME_MAX = 21 * 60;
export const TIME_STEP = 5;
const COARSE_STEP = 15;

/**
 * Every slider step from `min` to `max`, in the order to work them out: the coarse steps
 * nearest `current` first (so scrubbing soon finds a close time ready), then the fine steps,
 * also nearest first. `current` itself comes first when it is a step.
 */
export function precomputeOrder(
  current: number,
  min = TIME_MIN,
  max = TIME_MAX,
  step = TIME_STEP,
  coarse = COARSE_STEP,
): number[] {
  const steps: number[] = [];
  for (let m = min; m <= max; m += step) steps.push(m);
  const near = (a: number, b: number) => Math.abs(a - current) - Math.abs(b - current) || a - b;
  const isCoarse = (m: number) => (m - min) % coarse === 0;
  const first = steps.filter((m) => m === current);
  const coarseSteps = steps.filter((m) => m !== current && isCoarse(m)).sort(near);
  const fineSteps = steps.filter((m) => m !== current && !isCoarse(m)).sort(near);
  return [...first, ...coarseSteps, ...fineSteps];
}

/** Results for one day of one site. Anything stored under another key is dropped. */
export class ShadowDayCache<R> {
  private key: string | null = null;
  private readonly byMinute = new Map<number, R>();

  /** Starts over if the site, buildings or date (the key) changed. */
  use(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.byMinute.clear();
  }

  get(key: string | null, minute: number): R | undefined {
    return key !== null && key === this.key ? this.byMinute.get(minute) : undefined;
  }

  has(key: string | null, minute: number): boolean {
    return this.get(key, minute) !== undefined;
  }

  set(key: string, minute: number, result: R): void {
    if (key !== this.key) return;
    this.byMinute.set(minute, result);
  }

  get size(): number {
    return this.byMinute.size;
  }

  clear(): void {
    this.key = null;
    this.byMinute.clear();
  }
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

/** A short id that changes when the array is replaced (a height override replaces it). */
export function identityToken(value: object | null | undefined): string {
  if (!value) return '0';
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return String(id);
}
