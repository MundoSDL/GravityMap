// src/state/history.ts
// One shared undo/redo history for everything the user draws or edits (v1.1.0).
//
// Each kind of user work (the site outline, sketch notes, section lines, building edits, saved 3D
// views, placed models) registers a "domain": how to read its current value and how to put a value
// back. The history watches every domain, groups the changes that belong to one action into one
// step, and undo/redo write the earlier or later values back. A tool never has to know about the
// history, so a new tool joins by adding one domain (see `history-domains.ts`).
//
// Values are kept by reference, so a domain's state must be replaced, never changed in place (the
// state files already work this way).
import { batch, effect, signal, untracked } from '@preact/signals';
import type { TranslationKey } from '../i18n';

export interface HistoryDomain<T> {
  id: string;
  /** Names the domain in the toast and the button tooltip, for example "sketch notes". */
  label: TranslationKey;
  /** Reads the current value. Everything it reads from a signal is watched. */
  read: () => T;
  /** Puts a value back. Called while the history is not recording. */
  write: (value: T) => void;
  /** Whether two values are the same; defaults to `Object.is`. */
  equals?: (a: T, b: T) => boolean;
  /**
   * True while the value is only being worked on (a shape that is half drawn). Changes then are
   * not recorded; the value is taken once this turns false, so the whole piece of work is one step.
   * Whatever it reads must also be read by `read`, so that the domain is looked at again.
   */
  hold?: () => boolean;
}

/** Most steps kept; the oldest go first. */
export const MAX_HISTORY_STEPS = 100;
/**
 * Changes less than this far apart (ms) belong to one step: a drag, or typing a label. A pointer
 * press always starts a new step (see `checkpoint`).
 */
export const QUIET_MS = 350;

interface Entry {
  def: HistoryDomain<unknown>;
  /** The latest value seen. */
  current: unknown;
  stop: () => void;
}

interface Change {
  before: unknown;
  after: unknown;
}

interface Step {
  changes: Map<string, Change>;
}

const entries = new Map<string, Entry>();
let past: Step[] = [];
let future: Step[] = [];
/** The value each changed domain had before the step that is being collected. */
let pending: Map<string, unknown> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = 0;

/** How many steps can be undone / redone, and what the next one is about. */
export const undoDepth = signal(0);
export const redoDepth = signal(0);
export const undoLabel = signal<TranslationKey | null>(null);
export const redoLabel = signal<TranslationKey | null>(null);

function publish(): void {
  undoDepth.value = past.length;
  redoDepth.value = future.length;
  const u = past[past.length - 1];
  const r = future[future.length - 1];
  undoLabel.value = u ? labelOf(u) : null;
  redoLabel.value = r ? labelOf(r) : null;
}

function labelOf(step: Step): TranslationKey | null {
  const first = step.changes.keys().next().value;
  return first === undefined ? null : (entries.get(first)?.def.label ?? null);
}

function same(entry: Entry, a: unknown, b: unknown): boolean {
  return entry.def.equals ? entry.def.equals(a, b) : Object.is(a, b);
}

/** Closes the step that is being collected, so the next change starts a new one. */
export function checkpoint(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  const collected = pending;
  pending = null;
  if (!collected) return;
  const changes = new Map<string, Change>();
  for (const [id, before] of collected) {
    const entry = entries.get(id);
    if (!entry || same(entry, before, entry.current)) continue;
    changes.set(id, { before, after: entry.current });
  }
  if (changes.size === 0) return;
  past.push({ changes });
  if (past.length > MAX_HISTORY_STEPS) past = past.slice(past.length - MAX_HISTORY_STEPS);
  future = [];
  publish();
}

function noteChange(entry: Entry, value: unknown): void {
  if (paused > 0) {
    entry.current = value;
    return;
  }
  if (!pending) pending = new Map();
  if (!pending.has(entry.def.id)) pending.set(entry.def.id, entry.current);
  entry.current = value;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(checkpoint, QUIET_MS);
}

/** Starts recording one kind of user work. Returns a function that stops it. */
export function registerHistoryDomain<T>(def: HistoryDomain<T>): () => void {
  if (entries.has(def.id)) return () => undefined;
  const entry: Entry = {
    def: def as HistoryDomain<unknown>,
    current: undefined,
    stop: () => undefined,
  };
  let first = true;
  entry.stop = effect(() => {
    const value = def.read();
    if (first) {
      first = false;
      entry.current = value;
      return;
    }
    if (untracked(() => def.hold?.() === true)) return;
    noteChange(entry, value);
  });
  entries.set(def.id, entry);
  return () => {
    entry.stop();
    entries.delete(def.id);
  };
}

function rebase(): void {
  for (const entry of entries.values()) entry.current = untracked(entry.def.read);
}

/**
 * Runs `fn` without recording what it changes, for loading a project or reading saved work back.
 * Steps recorded before it stay, so use `resetHistory` when what was loaded replaces them.
 */
export function withoutHistory<T>(fn: () => T): T {
  checkpoint();
  paused += 1;
  try {
    return fn();
  } finally {
    paused -= 1;
    if (paused === 0) rebase();
  }
}

/** Forgets every step, for example when another project is opened. */
export function resetHistory(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  pending = null;
  past = [];
  future = [];
  rebase();
  publish();
}

/**
 * Takes one domain out of every step, for work that no longer has anything to apply to (the
 * building edits when the loaded site is cleared).
 */
export function forgetHistoryDomain(id: string): void {
  checkpoint();
  const strip = (steps: Step[]): Step[] =>
    steps.filter((s) => {
      s.changes.delete(id);
      return s.changes.size > 0;
    });
  past = strip(past);
  future = strip(future);
  const entry = entries.get(id);
  if (entry) entry.current = untracked(entry.def.read);
  publish();
}

function apply(step: Step, side: 'before' | 'after'): void {
  paused += 1;
  try {
    batch(() => {
      for (const [id, change] of step.changes) {
        entries.get(id)?.def.write(change[side]);
      }
    });
  } finally {
    paused -= 1;
  }
  rebase();
}

/** Undoes the latest step. Returns what it was about, or null when there was nothing to undo. */
export function undoHistory(): TranslationKey | null {
  checkpoint();
  const step = past.pop();
  if (!step) return null;
  const label = labelOf(step);
  apply(step, 'before');
  future.push(step);
  publish();
  return label;
}

/** Redoes the step that was undone last. Returns what it was about, or null. */
export function redoHistory(): TranslationKey | null {
  checkpoint();
  const step = future.pop();
  if (!step) return null;
  const label = labelOf(step);
  apply(step, 'after');
  past.push(step);
  publish();
  return label;
}

/** For tests: stop watching everything and forget all steps. */
export function resetHistoryForTests(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  pending = null;
  paused = 0;
  past = [];
  future = [];
  for (const entry of entries.values()) entry.stop();
  entries.clear();
  publish();
}

/** True when both lists hold the same items (so two empty lists are the same, whichever array they are). */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
}

/** True when every listed field of `a` and `b` is the same reference (for domains made of several signals). */
export function sameFields<T extends Record<string, unknown>>(a: T, b: T): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
}
