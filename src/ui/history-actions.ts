// src/ui/history-actions.ts
// Undo and Redo as the person uses them: the buttons, Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z and
// Ctrl + Y, and the short message that says what was undone. The history itself is in
// `state/history.ts`; what it covers is listed in `state/history-domains.ts`.
import { computed, signal } from '@preact/signals';
import type { TranslationKey } from '../i18n';
import { checkpoint, redoDepth, redoHistory, undoDepth, undoHistory } from '../state/history';
import { sketchDraft, sketchTool } from '../state/sketches';

export interface HistoryToast {
  /** Counts up, so the same message shown twice still restarts its timer. */
  n: number;
  kind: 'undone' | 'redone' | 'nothingToUndo' | 'nothingToRedo';
  what: TranslationKey | null;
}

export const historyToast = signal<HistoryToast | null>(null);

/** A sketch that is not finished yet counts: Undo takes its last corner back first. */
export const canUndo = computed(
  () => undoDepth.value > 0 || (sketchTool.value !== 'none' && sketchDraft.value.length > 0),
);
export const canRedo = computed(() => redoDepth.value > 0);

const TOAST_MS = 2200;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let toastCount = 0;

function say(kind: HistoryToast['kind'], what: TranslationKey | null): void {
  toastCount += 1;
  historyToast.value = { n: toastCount, kind, what };
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    historyToast.value = null;
  }, TOAST_MS);
}

export function undo(): void {
  if (sketchTool.peek() !== 'none' && sketchDraft.peek().length > 0) {
    sketchDraft.value = sketchDraft.peek().slice(0, -1);
    return;
  }
  const what = undoHistory();
  if (what) say('undone', what);
  else say('nothingToUndo', null);
}

export function redo(): void {
  const what = redoHistory();
  if (what) say('redone', what);
  else say('nothingToRedo', null);
}

const TEXT_INPUT_TYPES = new Set([
  '',
  'text',
  'search',
  'number',
  'email',
  'url',
  'tel',
  'password',
  'date',
  'time',
  'datetime-local',
]);

/** A field where Ctrl/Cmd + Z belongs to the browser (undoing typing). */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return TEXT_INPUT_TYPES.has((el as HTMLInputElement).type);
  return false;
}

/** Whether a dialog is open. The welcome screen stays in the page, hidden, so only shown ones count. */
function dialogOpen(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[aria-modal="true"]')) {
    if (!el.closest('[hidden]') && getComputedStyle(el).display !== 'none') return true;
  }
  return false;
}

/** Which action a key press asks for, or null. */
export function historyKeyAction(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): 'undo' | 'redo' | null {
  if (e.altKey || (!e.ctrlKey && !e.metaKey)) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  // Ctrl + Y is Redo on Windows and Linux; on a Mac Cmd + Y belongs to the browser.
  if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey) return 'redo';
  return null;
}

/** Listens for the shortcuts. Returns a function that stops. */
export function installHistoryShortcuts(): () => void {
  const onKeyDown = (e: KeyboardEvent): void => {
    const action = historyKeyAction(e);
    if (!action) return;
    if (isTyping(e.target)) return;
    // A dialog is open: leave the map behind it alone.
    if (dialogOpen()) return;
    e.preventDefault();
    // Before the map's own key handling, which tracks held keys such as Z (3D zoom).
    e.stopImmediatePropagation();
    if (action === 'undo') undo();
    else redo();
  };
  // A press anywhere starts a new step, so two quick clicks are two steps and a drag is one.
  const onPointerDown = (): void => checkpoint();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
  };
}
